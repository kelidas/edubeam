/**
 * How the editor draws with @edubeam/plot: its symbols, labels and settings in plot's terms.
 *
 * Shared by the canvas (PlotPicture) and by every picture drawn once and kept: the Appearance
 * preview, the image export and the thumbnails. They all look alike because they are all built here.
 */
import { DRAWING_PALETTES, type ThemeName } from '@/utils/theme';
import { toRaw } from 'vue';
import type { Analysis } from '@/store/viewer';
import {
  BeamConcentratedDeformation,
  BeamConcentratedLoad,
  BeamElementTrapezoidalEdgeLoad,
  BeamElementUniformEdgeLoad,
  BeamTemperatureLoad,
  DofID,
  Beam2D,
  type BeamElementLoad,
  type LoadCase,
  type Node,
} from '@edubeam/fem';
import {
  alternativeResultGroups,
  cleanPiecewise,
  fitPiece,
  maxAbs,
  type MemberResults,
  buildStructureScene,
  fitScene,
  layoutStructure,
  innerBreaks,
  memberFrame,
  mergePaths,
  modelFromSolver,
  nodeMap,
  pieceExtrema,
  formatNumber,
  resolveScene,
  project,
  sceneSvg,
  supportKind,
  supportPlacement,
  RESULT_LAYERS,
  type Anchor,
  type Fit,
  type PlotLayer,
  type PlotLoad,
  type PlotModel,
  type PlotNode,
  type ResolveOptions,
  type ResolvedPath,
  type ResolvedScene,
  type SceneItem,
  type StructureSceneOptions,
  type SymbolSizes,
  type Tone,
  type Transform,
  type Units,
} from '@edubeam/plot';
import type { DiagramStyle } from '@/utils/diagramStyle';
import { clampDirection } from '@/utils/clampSymbol';
import { elementBreaks } from '@/utils/elementSampling';
import { reachAlong, standsOut, type ScreenPoint } from '@/utils/loadReach';
import { formatResultAsText } from '@/utils/numberDisplay';

/**
 * What of a model can be drawn: an element naming a node that is gone (saved by a version that let
 * one through, or in an old link) is left out with its loads and results, as the editor's own
 * drawing leaves it out, rather than failing the whole picture. So is a load on nothing.
 */
export const drawablePart = (model: PlotModel): PlotModel => {
  const nodes = new Set(model.nodes.map((n) => n.id));
  const members = model.members.filter((m) => nodes.has(m.start) && nodes.has(m.end));
  const kept = new Set(members.map((m) => m.id));
  const loads = model.loads.filter((l) => ('member' in l ? kept.has(l.member) : nodes.has(l.node)));
  if (members.length === model.members.length && loads.length === model.loads.length) return model;
  return {
    nodes: model.nodes,
    members,
    loads,
    results: model.results && {
      ...model.results,
      members: Object.fromEntries(Object.entries(model.results.members).filter(([id]) => kept.has(id))),
    },
  };
};

type PlotSolver = Parameters<typeof modelFromSolver>[0];

const MASS_KINDS: ReadonlySet<string> = new Set(['nodalMass', 'memberMass']);

/**
 * Whether plot can draw this case: it knows no imposed deformation, neither its symbol nor the step
 * it makes in the deflected shape, and the editor's own drawing takes over.
 */
export const plotReadsLoads = (lc: LoadCase): boolean =>
  lc.elementLoadList.every((load) => !(load instanceof BeamConcentratedDeformation));

/**
 * Loads drawn beside the model's own: plot knows none over part of a member, and none switched off.
 * Each is the load of a model of its own, so that plot draws it as any other: one over part of a
 * member, on a member that is that part.
 */
interface LoadAside {
  readonly model: PlotModel;
  /** The loads already drawn where it is, which it stands clear of as it would in one model with them */
  readonly among: readonly PlotLoad[];
  /** Over part of its member alone, which its nodes are the ends of */
  readonly part: boolean;
  /** Switched off: drawn faintly, as it counts for nothing. */
  readonly off: boolean;
}

/** The editor's model, with what plot has no place for in its own */
export interface EditorModel extends PlotModel {
  readonly asides?: readonly LoadAside[];
  /** Items of its own that the layers on show call for: what is in them is the caller's to say. */
  readonly extra?: (options: StructureSceneOptions) => readonly SceneItem[];
}

/** The opacity of a load that is switched off, as the editor's own drawing has it */
const OFF_OPACITY = 0.3;

const loadOf = (lc: LoadCase, source: string | undefined) => {
  const [kind, index] = (source ?? '').split(':');
  const list = kind === 'nodalLoad' ? lc.nodalLoadList : kind === 'elementLoad' ? lc.elementLoadList : lc.prescribedBC;
  return list[Number(index)];
};

/** The stretch of its member a load covers as a model of its own, its other end first if it was given so */
const overPart = (model: PlotModel, load: PlotLoad, part: BeamElementTrapezoidalEdgeLoad): PlotModel | null => {
  const member = load.kind === 'distributed' ? model.members.find((m) => m.id === load.member) : undefined;
  if (!member || load.kind !== 'distributed') return null;

  const frame = memberFrame(model, member, nodeMap(model));
  const [a, b] = [part.from ?? 0, part.to ?? frame.length].map((x) => Math.min(Math.max(x, 0), frame.length));
  const [from, to] = a <= b ? [a, b] : [b, a];
  const [start, end] = a <= b ? [load.start, load.end] : [load.end, load.start];
  if (!(to - from > 1e-9)) return null;

  const node = (id: string, x: number): PlotNode => ({
    id,
    x: frame.x + frame.tx * x,
    z: frame.z + frame.tz * x,
    fixity: { dx: false, dz: false, ry: false },
    angle: 0,
  });
  return {
    nodes: [node('from', from), node('to', to)],
    members: [{ id: member.id, start: 'from', end: 'to', hinges: [false, false] }],
    loads: [{ ...load, start, end }],
  };
};

/** The model of one member and its load, as the load's preview draws it */
export const withPreviewed = (model: PlotModel, load: BeamElementLoad): EditorModel => {
  if (!(load instanceof BeamElementTrapezoidalEdgeLoad && load.partial())) return model;

  const asides = model.loads.flatMap((own) => {
    const part = overPart(model, own, load);
    return part ? [{ model: part, among: [], part: true, off: false }] : [];
  });
  return { ...model, loads: [], asides };
};

/** The stretch of a member a load is over, m */
type Span = readonly [number, number];
const WHOLE: Span = [0, Infinity];

/** Whether two loads are on the same node or member, where plot puts one past the other */
const shares = (a: PlotLoad, b: PlotLoad) =>
  'member' in a ? 'member' in b && a.member === b.member : 'node' in b && a.node === b.node;

/** The loads sorted into the model's own and those drawn beside it */
const withAsides = (model: PlotModel, lc: LoadCase): EditorModel => {
  const own: PlotLoad[] = [];
  const beside: { model: PlotModel; load: PlotLoad; off: boolean; span: Span }[] = [];

  for (const load of model.loads) {
    const real = loadOf(lc, load.source);
    const off = real?.active === false;

    if (real instanceof BeamElementTrapezoidalEdgeLoad && real.partial()) {
      const part = overPart(model, load, real);
      const span = [real.from ?? 0, real.to ?? Infinity].sort((a, b) => a - b) as unknown as Span;
      if (part) beside.push({ model: part, load, off, span });
    } else if (off) {
      beside.push({ model: { nodes: model.nodes, members: model.members, loads: [load] }, load, off, span: WHOLE });
    } else own.push(load);
  }
  if (beside.length === 0) return model;

  const asides = beside.map(({ model: alone, load, off, span }, i): LoadAside => {
    const earlier = beside
      .slice(0, i)
      .filter((b) => Math.min(b.span[1], span[1]) - Math.max(b.span[0], span[0]) > 1e-9)
      .map((b) => b.load);
    return {
      model: alone,
      among: [...own, ...earlier].filter((other) => shares(other, load)),
      part: span !== WHOLE,
      off,
    };
  });
  return { ...model, loads: own, asides };
};

/**
 * The results with the pieces of a member ending where a load over part of it does: plot breaks them
 * at point loads alone, and one polynomial across the end of such a load is not the solver's.
 */
const withPartialPieces = (model: PlotModel, solver: { domain: LoadCase['domain'] }, lc: LoadCase): PlotModel => {
  const { results } = model;
  if (!results) return model;

  const broken = new Set(
    lc.elementLoadList
      .filter((load) => load.active !== false && load instanceof BeamElementTrapezoidalEdgeLoad && load.partial())
      .map((load) => String(load.target))
  );
  if (broken.size === 0) return model;

  const largest = (keys: readonly (keyof MemberResults)[]) =>
    Math.max(0, ...Object.values(results.members).flatMap((m) => keys.map((k) => maxAbs(m[k]))));
  const tolerance = {
    N: Math.max(1e-9 * largest(['N']), 1e-6),
    V: Math.max(1e-9 * largest(['V']), 1e-6),
    M: Math.max(1e-9 * largest(['M']), 1e-6),
    u: Math.max(1e-9 * largest(['u', 'w']), 1e-12),
    w: Math.max(1e-9 * largest(['u', 'w']), 1e-12),
  };

  const members: Record<string, MemberResults> = { ...results.members };
  for (const id of Object.keys(members)) {
    const element = broken.has(id) ? solver.domain.elements.get(id) : undefined;
    if (!(element instanceof Beam2D)) continue;

    const { l } = element.computeGeo();
    const inner = elementBreaks(element, lc).filter((x) => x > 1e-9 * l && x < l * (1 - 1e-9));
    const bounds = [...new Set([0, ...inner, l])].sort((a, b) => a - b);
    const pieces = (key: keyof MemberResults, at: (x: number) => number, degree: number) =>
      cleanPiecewise(
        bounds.slice(1).map((x1, i) => fitPiece(at, bounds[i], x1, degree)),
        tolerance[key]
      );

    members[id] = {
      N: pieces('N', (x) => element.computeNormalForceAt(lc, x), 3),
      V: pieces('V', (x) => element.computeShearForceAt(lc, x), 3),
      M: pieces('M', (x) => element.computeBendingMomentAt(lc, x), 3),
      u: pieces('u', (x) => element.computeLocalDeflAt(lc, x).u, 5),
      w: pieces('w', (x) => element.computeLocalDeflAt(lc, x).w, 5),
    };
  }

  return { ...model, results: { ...results, members } };
};

/** What the loads are marked by that only hold their place */
const OTHER = 'other';

const amongOthers = ({ model, among }: LoadAside): PlotModel => ({
  ...model,
  loads: [...among.map((load) => ({ ...load, source: OTHER })), ...model.loads],
});

/** A clamp turned by its member rather than by its own axes, which its reactions are along */
const turnedClamp = (model: PlotModel, node: PlotNode): boolean => {
  const { kind, rotation } = supportPlacement(model, node);
  return kind === 'fixed' && Math.abs(Math.sin(2 * ((rotation * Math.PI) / 180 - node.angle))) > 1e-6;
};

/**
 * What plot builds of the structure. It draws a reaction along its support's symbol wherever the two
 * are near, and a clamp's symbol stands across its member: a force along x or z came out along the
 * member, or both on one line. Such a clamp's reactions are built as a pin's, whose symbol keeps to the axes.
 */
const buildWithReactions = (model: PlotModel, options: StructureSceneOptions): SceneItem[] => {
  const { results } = model;
  if (!results || !options.layers.has('reactions')) return buildStructureScene(model, options);

  const turned = new Set(model.nodes.filter((node) => turnedClamp(model, node)).map((node) => node.id));
  if (turned.size === 0) return buildStructureScene(model, options);

  const reactionsOf = (kept: (node: string) => boolean) => ({
    ...results,
    reactions: results.reactions.filter((r) => kept(r.node)),
  });
  const pinned: PlotModel = {
    ...model,
    nodes: model.nodes.map((n) => (turned.has(n.id) ? { ...n, fixity: { dx: true, dz: true, ry: false } } : n)),
    results: reactionsOf((node) => turned.has(node)),
  };
  return [
    ...buildStructureScene({ ...model, results: reactionsOf((node) => !turned.has(node)) }, options),
    ...buildStructureScene(pinned, { ...options, layers: new Set<PlotLayer>(['reactions']) }).filter(
      (item) => item.group === 'reactions'
    ),
  ];
};

/** The clamps plot turns by the mean of their members, each turned by `clampDirection` instead */
const ownClamps = (model: PlotModel): PlotNode[] => {
  const nodes = nodeMap(model);
  return model.nodes.flatMap((node) => {
    if (supportKind(node.fixity) !== 'fixed') return [];

    const members = model.members.flatMap((member) => {
      if (member.start !== node.id && member.end !== node.id) return [];
      const { tx, tz } = memberFrame(model, member, nodes);
      return [member.start === node.id ? { x: tx, z: tz } : { x: -tx, z: -tz }];
    });
    if (members.length === 1 && Math.abs(node.angle) <= 1e-9) return [];
    const { x, z } = clampDirection(node.angle, members);
    // A clamp with no members stands by its angle, its wall below it
    return [{ ...node, angle: Math.atan2(x, -z) }];
  });
};

const buildStructure = (model: PlotModel, options: StructureSceneOptions): SceneItem[] => {
  const items = buildWithReactions(model, options);
  if (!options.layers.has('supports')) return items;

  const clamps = ownClamps(model);
  if (clamps.length === 0) return items;

  const symbols = buildStructureScene(
    { nodes: clamps, members: [], loads: [] },
    { ...options, layers: new Set<PlotLayer>(['supports']) }
  ).filter((item) => item.group === 'supports');
  const redrawn = new Set(symbols.map((item) => item.entity));
  const first = items.findIndex((item) => item.group === 'supports');
  const kept = (part: readonly SceneItem[]) =>
    part.filter((item) => item.group !== 'supports' || !redrawn.has(item.entity));
  return first === -1 ? items : [...items.slice(0, first), ...symbols, ...kept(items.slice(first))];
};

type ForceLoad = Extract<PlotLoad, { kind: 'nodalForce' | 'pointForce' }>;
const isForce = (load: PlotLoad): load is ForceLoad => load.kind === 'nodalForce' || load.kind === 'pointForce';

/** The area a distributed load is drawn over, on its member */
interface Band {
  readonly member: string;
  readonly area: readonly Anchor[];
}

const bandsOf = (items: readonly SceneItem[], loads: readonly PlotLoad[]): Band[] => {
  const members = new Map(loads.flatMap((l) => (l.kind === 'distributed' && l.source ? [[l.source, l.member]] : [])));
  return items.flatMap((item) => {
    const member = item.entity === undefined ? undefined : members.get(item.entity);
    if (item.kind !== 'path' || !item.hitArea || member === undefined) return [];
    return [{ member, area: item.segments.flatMap((segment) => ('p' in segment ? [segment.p] : [])) }];
  });
};

/** Below this the fit is only measuring, and lengths along the model mean nothing beside the symbols */
const MEASURED_SCALE = 50;

/** Plot's layer of the loads */
const LOAD_LAYER = 7;

/** More than this off a band's arrows (a sine), a force slants */
const SLANT = 0.17;

/** An arrow's tip is at most this far from its point, px: one further is stacked on another force */
const NEAR = 4;

/** The lines from a moved force to its point that are drawn only where the force is marked */
export const FORCE_LINE = 'forceLine';

interface Move extends ScreenPoint {
  /** Where the force acts */
  readonly at: Anchor;
  /** The arrow's own gap from there, px */
  readonly gap: ScreenPoint;
  /** Across the arrows of a band it is put past, so that it does not stand over its point */
  readonly slants: boolean;
}

/** How far a force's arrow is moved to stand on the bands it would be drawn among, px; null where it is not */
const pastBands = (
  model: PlotModel,
  force: ForceLoad,
  arrow: readonly SceneItem[],
  bands: readonly Band[],
  optionsScale: number
): Move | null => {
  const scale = Math.max(optionsScale, MEASURED_SCALE);
  const nodes = nodeMap(model);
  const members = model.members.filter((m) =>
    force.kind === 'pointForce' ? m.id === force.member : m.start === force.node || m.end === force.node
  );
  const shaft = arrow.find((item) => item.kind === 'path' && item.segments.length === 2);
  if (shaft?.kind !== 'path') return null;

  const [from, to] = shaft.segments.flatMap((segment) => ('p' in segment ? [segment.p] : []));
  if (!from || !to) return null;
  // The side of the point it acts at that it is drawn on, which is where it goes further
  const x = from.dx + to.dx;
  const y = from.dy + to.dy;
  const length = Math.hypot(x, y);
  if (!(length > 0)) return null;
  const out = { x: x / length, y: y / length };

  const inTheWay = members.flatMap((member) => {
    const frame = memberFrame(model, member, nodes);
    if (!standsOut(out, { x: frame.tx, y: frame.tz })) return [];
    return (
      bands
        .filter((band) => band.member === member.id)
        // Only those over the point itself: one a slanting arrow would meet further along is not in its way
        .filter(({ area }) => {
          const along = (p: Anchor) => (p.x - from.x) * frame.tx + (p.z - from.z) * frame.tz;
          const ends = area.map(along);
          return Math.min(...ends) <= 1e-9 * frame.length && Math.max(...ends) >= -1e-9 * frame.length;
        })
        .map(({ area }) => area.map((p) => ({ x: p.x * scale + p.dx, y: p.z * scale + p.dy })))
    );
  });
  const reach = reachAlong({ x: from.x * scale, y: from.z * scale }, out, inTheWay);
  if (reach === 0) return null;

  // A band's sides, at either end, are along its arrows; a triangle's is a point at one
  const slants = inTheWay.some((area) => {
    const side = [
      [area[0], area[1]],
      [area[area.length - 1], area[area.length - 2]],
    ]
      .map(([p, q]) => ({ x: q.x - p.x, y: q.y - p.y }))
      .reduce((p, q) => (Math.hypot(q.x, q.y) > Math.hypot(p.x, p.y) ? q : p));
    return Math.abs(out.x * side.y - out.y * side.x) > SLANT * Math.hypot(side.x, side.y);
  });
  const gap = Math.min(Math.hypot(from.dx, from.dy), Math.hypot(to.dx, to.dy));
  const near = Math.min(gap, NEAR);
  return {
    x: out.x * reach,
    y: out.y * reach,
    at: { ...from, dx: 0, dy: 0 },
    gap: { x: out.x * near, y: out.y * near },
    slants,
  };
};

/** What shows where a moved force acts: a dot on its member, and a line where it is not over its point */
const pointed = (force: ForceLoad, move: Move, hoverLines: boolean): SceneItem[] => {
  const { at, gap, slants } = move;
  const line: SceneItem = {
    kind: 'path',
    group: slants ? 'loads' : FORCE_LINE,
    entity: force.source,
    layer: LOAD_LAYER,
    tone: 'load',
    width: 1,
    dash: '3 3',
    cap: 'butt',
    opacity: 0.7,
    segments: [
      { op: 'M', p: at },
      { op: 'L', p: movedAnchor(at, { x: move.x + gap.x, y: move.y + gap.y }) },
    ],
  };
  const dot: SceneItem = {
    kind: 'circle',
    group: 'loads',
    entity: force.source,
    layer: LOAD_LAYER,
    at,
    r: 2.5,
    tone: 'load',
    width: 0,
    fill: 'tone',
  };
  // A node shows where a force at it acts
  return [...(slants || hoverLines ? [line] : []), ...(force.kind === 'pointForce' ? [dot] : [])];
};

const movedAnchor = (a: Anchor, by: ScreenPoint): Anchor => ({ ...a, dx: a.dx + by.x, dy: a.dy + by.y });

const moved = (item: SceneItem, by: ScreenPoint | null): SceneItem => {
  if (!by) return item;
  if (item.kind === 'path') {
    const segments = item.segments.map((segment): typeof segment => {
      switch (segment.op) {
        case 'Z':
          return segment;
        case 'C':
          return {
            ...segment,
            c1: movedAnchor(segment.c1, by),
            c2: movedAnchor(segment.c2, by),
            p: movedAnchor(segment.p, by),
          };
        case 'A':
          return { ...segment, center: movedAnchor(segment.center, by), p: movedAnchor(segment.p, by) };
        default:
          return { ...segment, p: movedAnchor(segment.p, by) };
      }
    });
    return { ...item, segments };
  }
  const at = movedAnchor(item.at, by);
  if (item.kind === 'circle') return { ...item, at };
  return {
    ...item,
    at,
    alternatives: item.alternatives?.map((place) => ({ ...place, at: movedAnchor(place.at, by) })),
  };
};

/**
 * The loads' items with the forces past the bands: plot draws a force right at its point, where a
 * distributed load over it hides it. The forces are built on their own, a load's own moment sharing its name.
 */
const withForcesPast = (
  items: readonly SceneItem[],
  model: PlotModel,
  bands: readonly Band[],
  options: StructureSceneOptions,
  hoverLines: boolean
): SceneItem[] => {
  const forces = model.loads.filter(isForce);
  if (forces.length === 0 || bands.length === 0) return [...items];

  const loadItems = (loads: readonly PlotLoad[]) =>
    buildStructureScene({ ...model, loads }, { ...options, layers: new Set<PlotLayer>(['loads']) }).filter(
      (item) => item.group === 'loads'
    );
  const arrows = loadItems(forces.map((force, i) => ({ ...force, source: `force:${i}` })));
  const placed = forces.flatMap((force, i) => {
    const own = arrows.filter((item) => item.entity === `force:${i}`);
    const by = pastBands(model, force, own, bands, options.scale);
    return [
      ...(by ? pointed(force, by, hoverLines) : []),
      ...own.map((item) => ({ ...moved(item, by), entity: force.source })),
    ];
  });

  const others = items.filter((item) => item.group !== 'loads');
  const first = items.findIndex((item) => item.group === 'loads');
  const at = first === -1 ? others.length : first;
  return [
    ...others.slice(0, at),
    ...loadItems(model.loads.filter((load) => !isForce(load))),
    ...placed,
    ...others.slice(at),
  ];
};

/**
 * What plot builds of the model, and the loads beside it. With `hoverLines`, also the lines of
 * FORCE_LINE, for a caller that shows them with what is hovered or selected.
 */
export const buildEditorScene = (
  model: EditorModel,
  options: StructureSceneOptions,
  hoverLines = false
): SceneItem[] => {
  const own = buildStructure(model, options);
  const extra = model.extra?.(options) ?? [];
  if (!options.layers.has('loads')) return [...own, ...extra];

  const loads = { ...options, layers: new Set<PlotLayer>(['loads']) };
  const beside = (model.asides ?? []).map((aside) => ({
    aside,
    items: buildStructureScene(amongOthers(aside), loads).filter(
      (item) => item.group === 'loads' && item.entity !== OTHER
    ),
  }));
  const bands = [
    ...bandsOf(own, model.loads),
    ...beside.flatMap(({ aside, items }) => bandsOf(items, aside.model.loads)),
  ];
  return [
    ...withForcesPast(own, model, bands, options, hoverLines),
    ...extra,
    ...beside.flatMap(({ aside, items }) => {
      const force = aside.model.loads.find(isForce);
      const by = force ? pastBands(aside.model, force, items, bands, options.scale) : null;
      const pointer = force && by ? pointed(force, by, hoverLines) : [];
      return [...pointer, ...items.map((item) => moved(item, by))].map((placed): SceneItem => {
        if (!aside.off) return placed;
        return placed.kind === 'path' ? { ...placed, opacity: OFF_OPACITY } : { ...placed, tone: 'muted' };
      });
    }),
  ];
};

/**
 * The editor's model as plot draws it; throws on a model plot cannot read. The static analysis
 * shows the forces and the modal one the masses, so each leaves the other's loads out; the influence
 * lines show neither.
 */
export const readEditorModel = (solver: object, analysis: Analysis = 'static', mode?: number): EditorModel => {
  const real = (solver as { loadCases?: LoadCase[] }).loadCases?.[0];
  if (analysis === 'static' && real && !plotReadsLoads(real)) throw new Error('A load the plot drawing cannot show');

  // The raw solver: plot reads it once, it need not be tracked. Plot types it from its own copy of
  // @edubeam/fem, the same package deduplicated by the build. With `mode`, a modal solver's results
  // are that mode's shape.
  const model = drawablePart(
    modelFromSolver(toRaw(solver) as unknown as PlotSolver, mode === undefined ? {} : { mode })
  );
  // The influence lines' loads are another case's, and drawn by the editor; their results are added
  // by who draws them (see plotInfluence)
  if (analysis === 'influence') return { ...model, loads: [], results: undefined };

  const modal = analysis === 'modal';
  const shown = { ...model, loads: model.loads.filter((l) => MASS_KINDS.has(l.kind) === modal) };
  if (modal || !real) return shown;

  const lc = toRaw(real);
  return withAsides(withPartialPieces(shown, solver as { domain: LoadCase['domain'] }, lc), lc);
};

/** The node squares as the editor has always drawn them, px */
export const NODE_SIZE = 6;

/**
 * The editor's symbols, px: light member lines under the diagrams and hit strokes, one short arrow
 * for loads and reactions alike, and a moment, load or reaction, as the editor's nearly closed ring.
 */
export const EDITOR_SIZES = {
  member: 2,
  pointShaft: 1.75,
  pointHead: 9,
  pointHeadWidth: 9,
  pointArrow: 36,
  reaction: 36,
  reactionShaft: 1.75,
  reactionHead: 9,
  reactionHeadWidth: 9,
  arc: 17,
  arcSweep: 292,
  arcWidth: 1.25,
  // The same head as every other arrow
  arcHead: 9,
  arcHeadHalf: 4.5,
  reactionArc: 17,
  reactionArcSweep: 292,
  // Close in, as the editor has always drawn them: a reaction's arrow just past its support
  // symbol, a node's name just off the node (or off a moment's ring round it)
  reactionGap: 3,
  reactionArcGap: 4,
  nodeLabelGap: 7,
  arcLabelGap: 22,
  arcLabelFirst: 7,
} as const satisfies Partial<SymbolSizes>;

/** The editor's colours, by name */
export interface EditorColors {
  readonly normalForce: string;
  readonly shearForce: string;
  readonly bendingMoment: string;
  readonly deformedShape: string;
  readonly loads: string;
  readonly reactions: string;
}

/** The editor's colours as plot's tones, on the theme's canvas: light, as on paper, unless asked */
export const editorTones = (c: EditorColors, theme: ThemeName = 'light'): Partial<Record<Tone | 'paper', string>> => ({
  ink: DRAWING_PALETTES[theme].ink,
  paper: DRAWING_PALETTES[theme].paper,
  muted: DRAWING_PALETTES[theme].muted,
  normal: c.normalForce,
  shear: c.shearForce,
  moment: c.bendingMoment,
  deformed: c.deformedShape,
  load: c.loads,
  reaction: c.reactions,
  tension: c.bendingMoment,
  compression: c.normalForce,
});

/** The Appearance and unit settings a drawing follows */
export interface EditorLook {
  readonly units: Units;
  readonly numberFormat: Intl.NumberFormat;
  /** The loads' values: given, so without the zeros results keep; `numberFormat` when left out */
  readonly loadNumberFormat?: Intl.NumberFormat;
  /** Written as the editor writes a displacement, see `displacementWriter` */
  readonly displacementText: (value: number) => string;
  readonly fontSize: number;
  /** The largest value of a diagram, px */
  readonly resultsScalePx: number;
  readonly diagramStyle: Readonly<DiagramStyle>;
  readonly supportSize: number;
  readonly resultLabelMode: 'axis' | 'horizontal';
  /** The deformed shape is a vibration mode's: its size means nothing, so no value or marker on it */
  readonly modeShape?: boolean;
}

/** The layers the editor's switches show */
export interface EditorLayerSwitches {
  readonly supports: boolean;
  readonly loads: boolean;
  readonly reactions: boolean;
  readonly nodeLabels: boolean;
  readonly memberLabels: boolean;
  readonly normalForce: boolean;
  readonly shearForce: boolean;
  readonly bendingMoment: boolean;
  readonly deformedShape: boolean;
}

export const editorLayers = (on: EditorLayerSwitches): ReadonlySet<PlotLayer> => {
  const layers: PlotLayer[] = ['members'];
  if (on.supports) layers.push('supports');
  if (on.loads) layers.push('loads');
  if (on.reactions) layers.push('reactions');
  if (on.nodeLabels) layers.push('nodeLabels');
  if (on.memberLabels) layers.push('memberLabels');
  if (on.normalForce) layers.push('N');
  if (on.shearForce) layers.push('V');
  if (on.bendingMoment) layers.push('M');
  if (on.deformedShape) layers.push('w');
  return new Set(layers);
};

/**
 * A displacement as the editor writes one: the labels' two decimals between 0.01 and 1000, and a
 * power of ten outside, in the user's style (engineering keeps it a multiple of three), where two
 * decimals would write a deflection of a few millimetres in metres as 0.00.
 */
export const displacementWriter =
  (format: Intl.NumberFormat, numberStyle: string) =>
  (value: number): string => {
    const magnitude = Math.abs(value);
    return value === 0 || (magnitude >= 0.01 && magnitude <= 1000)
      ? format.format(value)
      : formatResultAsText(value, numberStyle === 'engineering' ? 'engineering' : 'scientific', format);
  };

/** Each diagram's px per SI unit; left out, each diagram's largest value is drawn at the results scale */
export type DiagramScales = StructureSceneOptions['diagramScale'];

/** The scene options of an editor drawing at a scale, px per metre */
export const editorSceneOptions = (
  look: EditorLook,
  layers: ReadonlySet<PlotLayer>,
  scale: number,
  diagramScale?: DiagramScales
): StructureSceneOptions => ({
  layers,
  compact: false,
  sizes: EDITOR_SIZES,
  // Loads as the editor annotates them: bare numbers (the units are in the corner), a distributed
  // load at both ends
  loadLabels: 'ends',
  // and a constant diagram at both ends too, as students annotate every segment
  constantDiagrams: 'ends',
  // and a corner's moment at each member's end
  cornerValues: 'each',
  // A busy editor view: labels keep off the supports, and values may stand further aside
  labelsAvoidSupports: true,
  // A load's two components as the two loads they were entered as
  splitLoads: true,
  // Nodes are placed before they are connected, and must be seen to be connected
  freeNodes: true,
  // Where it moves most, marked as a student marks w_max; a mode's size means nothing, so not on one
  displacementMarker: !look.modeShape,
  displacementValues: !look.modeShape,
  // and each maximum inside a member with its ordinate
  extremeOrdinates: true,
  // Two values on one ordinate line side by side, not one pushed out
  sideBySide: true,
  units: look.units,
  numberFormat: look.numberFormat,
  loadNumberFormat: look.loadNumberFormat,
  displacementText: look.displacementText,
  scale,
  diagramSize: look.resultsScalePx,
  deformedSize: look.resultsScalePx,
  diagramScale,
  momentOnTensionSide: look.diagramStyle.momentOnTensionSide,
  normalOnDashedSide: look.diagramStyle.normalOnDashedSide,
  shearOnDashedSide: look.diagramStyle.shearOnDashedSide,
  diagramFill: look.diagramStyle.fill,
  showDegrees: look.diagramStyle.showDegrees,
  supportScale: look.supportSize,
  fontSize: look.fontSize,
  resultLabelMode: look.resultLabelMode,
});

const YIELDING_GROUPS: ReadonlySet<string> = new Set(['loads']);

const LAST_GROUPS: ReadonlySet<string> = new Set(['memberLabels']);

/** Labels placed after the given data, and left out when crowded */
const LATE_GROUPS: ReadonlySet<string> = new Set([...RESULT_LAYERS, 'memberLabels']);

/** How the editor's labels are placed */
export const editorResolveOptions = (look: EditorLook, shown: ReadonlySet<PlotLayer>): ResolveOptions => ({
  fontSize: look.fontSize,
  alternativeGroups: alternativeResultGroups(shown),
  shields: new Set<string>(RESULT_LAYERS.filter((q) => shown.has(q))),
  // Loads, reactions and names first; the results and the members' names take what is left
  lateGroups: LATE_GROUPS,
  // The internal forces' values come before the loads': a load's band does not push them away, and
  // its values stand outside it
  yieldingGroups: YIELDING_GROUPS,
  // and are never left out
  keptGroups: YIELDING_GROUPS,
  // The members' names last of all: they find room round the loads' values or give way, not take the
  // place a load's value, never left out, then has to cover
  lastGroups: LAST_GROUPS,
});

/** A node square as a path, so a file writes it with the rest */
const nodeSquare = (x: number, y: number): ResolvedPath => ({
  group: 'nodes',
  d: `M${x - NODE_SIZE / 2} ${y - NODE_SIZE / 2}h${NODE_SIZE}v${NODE_SIZE}h${-NODE_SIZE}Z`,
  layer: 0,
  tone: 'ink',
  width: 0,
  fill: 'tone',
});

export interface FigureBox {
  /** px */
  readonly width: number;
  /** px */
  readonly height: number;
  /** Kept clear along every edge, px */
  readonly padding: number;
}

export interface EditorFigure {
  readonly fit: Fit;
  /** What is painted, alike paths merged, the node squares among them; its bounds with no translation */
  readonly scene: Pick<ResolvedScene, 'paths' | 'circles' | 'texts' | 'bounds'>;
}

/**
 * The model drawn as large as it fits a box, centred. The fit makes room for `reserve` too, so a
 * picture that switches between diagrams keeps its scale.
 */
export const editorFigure = (
  model: EditorModel,
  look: EditorLook,
  shown: ReadonlySet<PlotLayer>,
  box: FigureBox,
  reserve: readonly PlotLayer[] = [],
  diagramScale?: DiagramScales
): EditorFigure => {
  const fit = editorFit(model, look, new Set([...shown, ...reserve]), box, { diagramScale });
  return { fit, scene: editorScene(model, look, shown, fit, diagramScale, fit) };
};

/**
 * The share of its own room the structure keeps however much is drawn around it: below it, what
 * reaches past the box is let run over its edges, evenly, rather than shrink the structure to a dot.
 * An image export says so (see its overflow).
 */
const MIN_STRUCTURE_SHARE = 0.5;

export interface FitOptions {
  /** Points of whatever the caller draws beside the model, which must be in view too */
  readonly extra?: readonly Anchor[];
  readonly diagramScale?: DiagramScales;
  /**
   * The drawing is fitted as if it were at least this much as tall as wide, and as wide as tall: a
   * straight beam has no height, and fitted exactly it would run from edge to edge.
   */
  readonly minAspect?: number;
}

/**
 * The largest scale at which the model drawn with `layers`, and the `extra` points, fit a box,
 * centred in it - but never less than `MIN_STRUCTURE_SHARE` of the scale at which the members and
 * the extra points alone would fill it.
 */
export const editorFit = (
  model: EditorModel,
  look: EditorLook,
  layers: ReadonlySet<PlotLayer>,
  box: FigureBox,
  { extra = [], diagramScale, minAspect = 0 }: FitOptions = {}
): EditorFit => {
  const marks = extra.map((at): SceneItem => ({
    kind: 'circle',
    group: 'extra',
    layer: 0,
    at,
    r: 0,
    tone: 'ink',
    width: 0,
    fill: 'tone',
  }));
  const items = [...buildEditorScene(model, editorSceneOptions(look, layers, 1, diagramScale)), ...marks];
  // The room the drawing may take: no wider than its height allows at the least aspect, nor taller
  const innerW = Math.max(1, box.width - 2 * box.padding);
  const innerH = Math.max(1, box.height - 2 * box.padding);
  const room = {
    width: (minAspect > 0 ? Math.min(innerW, innerH / minAspect) : innerW) + 2 * box.padding,
    height: (minAspect > 0 ? Math.min(innerH, innerW / minAspect) : innerH) + 2 * box.padding,
    padding: box.padding,
    fontSize: look.fontSize,
  };
  // A model with no extent (one node, or none): nothing measures a scale, which a fit would grow
  // without end; a nominal span instead, as the classic drawing's fit takes
  const points = [...model.nodes.map((n) => ({ x: n.x, z: n.z })), ...extra];
  const extent = Math.max(
    0,
    Math.max(...points.map((p) => p.x)) - Math.min(...points.map((p) => p.x)),
    Math.max(...points.map((p) => p.z)) - Math.min(...points.map((p) => p.z))
  );
  if (!(extent > 1e-9)) {
    return editorCentred(model, look, layers, Math.min(innerW, innerH) / NOMINAL_SPAN_M, box, { extra, diagramScale });
  }
  const fit = fitScene(items, room);
  // What the caller draws beside the model is never let run over: it is as much the figure
  const members = buildStructureScene(model, editorSceneOptions(look, new Set<PlotLayer>(['members']), 1));
  const floor = MIN_STRUCTURE_SHARE * fitScene([...members, ...marks], room).s;
  return editorCentred(model, look, layers, Math.max(fit.s, floor), box, { extra, diagramScale });
};

/** A fit, and where in its box what it draws is painted, px */
export interface EditorFit extends Fit {
  readonly painted: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number };
}

/** The span a model with no extent is shown at, m: as the classic drawing's fit (fitBounds) */
const NOMINAL_SPAN_M = 10;

/**
 * The model drawn at a scale, centred in a box on what is painted, labels where they are placed (a
 * fit places them at their first places, and some end up at others or are left out), and on the
 * `extra` points.
 */
export const editorCentred = (
  model: PlotModel,
  look: EditorLook,
  layers: ReadonlySet<PlotLayer>,
  scale: number,
  box: { readonly width: number; readonly height: number },
  { extra = [], diagramScale }: Pick<FitOptions, 'extra' | 'diagramScale'> = {}
): EditorFit => {
  const t = { s: scale, tx: 0, ty: 0 };
  const placed = resolveScene(
    buildEditorScene(model, editorSceneOptions(look, layers, scale, diagramScale)),
    t,
    editorResolveOptions(look, layers)
  ).bounds;
  // Nothing painted (a lone node with its labels off) leaves the bounds infinite: on its nodes then
  const nodes = model.nodes.map((n) => project(t, { x: n.x, z: n.z, dx: 0, dy: 0 }));
  const finite = (v: number) => Number.isFinite(v);
  const xs = [placed.minX, placed.maxX, ...extra.map((a) => project(t, a)[0])].filter(finite);
  const ys = [placed.minY, placed.maxY, ...extra.map((a) => project(t, a)[1])].filter(finite);
  if (xs.length === 0) xs.push(...nodes.map(([x]) => x));
  if (ys.length === 0) ys.push(...nodes.map(([, y]) => y));
  const middle = (vs: readonly number[]) => (vs.length === 0 ? 0 : (Math.min(...vs) + Math.max(...vs)) / 2);
  const tx = box.width / 2 - middle(xs);
  const ty = box.height / 2 - middle(ys);
  return {
    s: scale,
    tx,
    ty,
    width: box.width,
    height: box.height,
    painted: {
      left: Math.min(...xs) + tx,
      top: Math.min(...ys) + ty,
      right: Math.max(...xs) + tx,
      bottom: Math.max(...ys) + ty,
    },
  };
};

/** How far a dimension line's value stands off its line, px (see Dimensioning) */
const DIMENSION_LABEL_PX = 10;

/**
 * What a fit must keep in view of the editor's dimension lines: their two ends, offset by their
 * distance (metres), and their value a little further out.
 */
export const dimensionAnchors = (
  lines: readonly {
    readonly points: readonly { readonly coords: readonly [number, number, number] }[];
    readonly distance: number;
  }[],
  fontSize: number
): Anchor[] =>
  lines.flatMap(({ points, distance }) => {
    const [a, b] = points;
    if (!a || !b) return [];
    const dx = b.coords[0] - a.coords[0];
    const dz = b.coords[2] - a.coords[2];
    const length = Math.hypot(dx, dz);
    if (!(length > 0)) return [];
    // As Dimensioning draws it: the line `distance` against its normal, the value a little along it
    const nx = dz / length;
    const nz = -dx / length;
    const ox = -nx * distance;
    const oz = -nz * distance;
    const out = DIMENSION_LABEL_PX + fontSize;
    return [
      { x: a.coords[0] + ox, z: a.coords[2] + oz, dx: 0, dy: 0 },
      { x: b.coords[0] + ox, z: b.coords[2] + oz, dx: 0, dy: 0 },
      { x: (a.coords[0] + b.coords[0]) / 2 + ox, z: (a.coords[2] + b.coords[2]) / 2 + oz, dx: nx * out, dy: nz * out },
    ];
  });

/**
 * What is painted of the model drawn with a transform, px: alike paths merged, a square on every
 * node, no hit areas. Labels that would leave the `viewport` are left out.
 */
export const editorScene = (
  model: EditorModel,
  look: EditorLook,
  shown: ReadonlySet<PlotLayer>,
  transform: Transform,
  diagramScale?: DiagramScales,
  viewport?: { readonly width: number; readonly height: number }
): EditorFigure['scene'] => {
  const items = buildEditorScene(model, editorSceneOptions(look, shown, transform.s, diagramScale));
  const resolved = resolveScene(items, transform, { ...editorResolveOptions(look, shown), viewport });
  const { s, tx, ty } = transform;
  return {
    paths: [
      ...mergePaths(resolved.paths).filter((p) => !p.hitArea),
      ...model.nodes.map((n) => nodeSquare(n.x * s + tx, n.z * s + ty)),
    ],
    // A hinge's circle over its node's square, as the editor paints them (squares, then circles): a
    // file is written layer by layer, and the squares' layer comes after the members' hinges
    circles: resolved.circles.map((c) => (c.group === 'members' ? { ...c, group: 'nodes' } : c)),
    texts: resolved.texts,
    bounds: resolved.bounds,
  };
};

/**
 * An editor figure as SVG text, to be shown in the page: in the page's own typeface, whichever that
 * is, as every other label in the app. `under` is markup drawn beneath the figure, in its px.
 */
export const editorFigureSvg = (
  figure: EditorFigure,
  look: EditorLook,
  colors: EditorColors,
  options: {
    readonly background?: boolean;
    readonly title?: string;
    readonly under?: string;
    readonly over?: string;
    /**
     * px the drawing and `over` stand lower than the figure's top, which is that much taller: a
     * band above it kept for the figure's title. `under` is not moved, so it can run the full height.
     */
    readonly shift?: number;
    /** The canvas it is drawn for: light, as on paper and in a file, unless asked */
    readonly theme?: ThemeName;
  } = {}
): string => {
  const shift = options.shift ?? 0;
  const svg = sceneSvg(
    figure.scene,
    { ...figure.fit, height: figure.fit.height + shift },
    {
      colors: editorTones(colors, options.theme),
      fontSize: look.fontSize,
      fontFamily: 'inherit',
      background: options.background,
      title: options.title,
    }
  );
  // `under` right after the root element, so all of the figure is above it; `over` last
  const at = svg.indexOf('>') + 1;
  const end = svg.lastIndexOf('</svg>');
  const body = svg.slice(at, end) + (options.over ?? '');
  const moved = shift ? `<g transform="translate(0 ${shift})">${body}</g>` : body;
  return svg.slice(0, at) + (options.under ?? '') + moved + svg.slice(end);
};

/** A guide line across a figure: vertical at `at` px from the left, or horizontal from the top */
export interface GuideLine {
  readonly axis: 'x' | 'y';
  /** px, in the figure */
  readonly at: number;
  /** The largest moment, where the shear is zero: drawn a little stronger */
  readonly extreme: boolean;
}

/**
 * The guide lines a student rules across a sheet to read the figures against each other: through
 * every member end, every step in the shear (a point load, a load's start or end) and every
 * extreme of the moment (where the shear is zero). A horizontal member's run vertically across the
 * figure, a vertical one's horizontally; an inclined member's would only cross the picture.
 */
export const sheetGuides = (model: PlotModel, fit: Fit): GuideLine[] => {
  const lines = new Map<string, GuideLine>();
  const add = (axis: 'x' | 'y', at: number, extreme: boolean) => {
    const key = `${axis}${Math.round(at * 2) / 2}`;
    const had = lines.get(key);
    if (!had || (extreme && !had.extreme)) lines.set(key, { axis, at, extreme });
  };
  const nodes = nodeMap(model);
  for (const m of model.members) {
    const f = memberFrame(model, m, nodes);
    const axis = Math.abs(f.tz) < 0.02 ? 'x' : Math.abs(f.tx) < 0.02 ? 'y' : null;
    if (!axis) continue;
    const r = model.results?.members[m.id];
    const stations = [0, f.length, ...(r ? [...innerBreaks(r.V), ...innerBreaks(r.M)] : [])];
    const extremes = r ? r.M.flatMap(pieceExtrema) : [];
    const px = (x: number) => (axis === 'x' ? (f.x + f.tx * x) * fit.s + fit.tx : (f.z + f.tz * x) * fit.s + fit.ty);
    for (const x of stations) add(axis, px(x), false);
    for (const x of extremes) add(axis, px(x), true);
  }
  return [...lines.values()];
};

/** How far below a figure each row of extreme dimensions sits, px */
const EXTREME_ROW_PX = 18;

/**
 * Where each extreme of the moment lies on a horizontal member: from the member's left end, as a
 * student measures x₀, the point where the shear is zero. Rows of them under the figure, which is
 * grown by `height` px to take them.
 */
export const extremeDimensions = (
  model: PlotModel,
  fit: Fit,
  look: EditorLook
): { readonly markup: string; readonly height: number } => {
  const nodes = nodeMap(model);
  const rows: [number, number][][] = [];
  const parts: string[] = [];
  for (const m of model.members) {
    const f = memberFrame(model, m, nodes);
    const r = model.results?.members[m.id];
    if (!r || Math.abs(f.tz) >= 0.02) continue;
    const px = (x: number) => (f.x + f.tx * x) * fit.s + fit.tx;
    // From the left end, whichever end the member starts at
    const left = f.tx > 0 ? 0 : f.length;
    for (const x of r.M.flatMap(pieceExtrema)) {
      const [a, b] = [px(left), px(x)].sort((p, q) => p - q);
      // The first row it fits in without running into another
      let row = rows.findIndex((taken) => taken.every(([c, d]) => b < c - 4 || a > d + 4));
      if (row === -1) row = rows.push([]) - 1;
      rows[row].push([a, b]);
      parts.push(dimensionMarkup(a, b, fit.height + EXTREME_ROW_PX * (row + 1) - 6, Math.abs(x - left), look));
    }
  }
  return { markup: parts.join(''), height: rows.length * EXTREME_ROW_PX };
};

/** Where the sizes of the given structure are measured to: its nodes, the point loads, and the ends of loads over part of a member */
const dimensionedPoints = (model: EditorModel, also: readonly Point[]): Point[] => {
  const nodes = nodeMap(model);
  const parts = (model.asides ?? []).filter((aside) => aside.part && !aside.off);
  const points: Point[] = [...model.nodes, ...also, ...parts.flatMap((aside) => aside.model.nodes)];
  for (const load of model.loads) {
    if (load.kind !== 'pointForce' && load.kind !== 'pointMoment') continue;
    const member = model.members.find((m) => m.id === load.member);
    if (!member) continue;
    const f = memberFrame(model, member, nodes);
    points.push({ x: f.x + f.tx * load.at, z: f.z + f.tz * load.at });
  }
  return points;
};

interface Point {
  readonly x: number;
  readonly z: number;
}

const inOrder = (values: readonly number[]) =>
  [...values].sort((a, b) => a - b).filter((v, i, all) => i === 0 || v - all[i - 1] > 1e-6);

/** The chain through the places, and the overall length too where it has more than one link */
const chainOf = (stops: readonly number[]): [number, number][][] => {
  if (stops.length < 2) return [];
  const links = stops.slice(1).map((v, i): [number, number] => [stops[i], v]);
  return links.length > 1 ? [links, [[stops[0], stops[stops.length - 1]]]] : [links];
};

/** How wide the strip beside a figure is that the heights of the given structure take, px; none for a level one */
export const heightDimensionsRoom = (model: EditorModel, also: readonly Point[] = []): number => {
  const rows = chainOf(inOrder(dimensionedPoints(model, also).map((p) => p.z))).length;
  return rows * EXTREME_ROW_PX;
};

/**
 * The given structure's sizes, as on an exercise sheet: along x a chain through every node and every
 * point load, and the overall length under it, below the figure, which is grown by `height` px; and
 * the same of its heights, right of what is painted, for which there is a strip (see heightDimensionsRoom).
 */
export const chainDimensions = (
  model: EditorModel,
  fit: Fit,
  look: EditorLook,
  /** Other places to measure to */
  also: readonly Point[] = [],
  /** How far right the figure is painted, px */
  right = Infinity
): { readonly markup: string; readonly height: number } => {
  const points = dimensionedPoints(model, also);
  const across = chainOf(inOrder(points.map((p) => p.x)));
  const up = chainOf(inOrder(points.map((p) => p.z)));
  const px = (x: number) => x * fit.s + fit.tx;
  const py = (z: number) => z * fit.s + fit.ty;
  const below = across.flatMap((links, row) =>
    links.map(([a, b]) => dimensionMarkup(px(a), px(b), fit.height + EXTREME_ROW_PX * (row + 1) - 6, b - a, look))
  );
  // A line of text clear of what is painted, or at the figure's edge where that is nearer
  const edge = fit.width - EXTREME_ROW_PX * (up.length - 1) - 4;
  const first = Math.min(edge, right + EXTREME_ROW_PX + 4);
  const beside = up.flatMap((links, row) =>
    links.map(([a, b]) => dimensionMarkup(py(a), py(b), first + EXTREME_ROW_PX * row, b - a, look, true))
  );
  return { markup: [...below, ...beside].join(''), height: across.length * EXTREME_ROW_PX };
};

/**
 * A dimension between two places on a line, px, as plot draws its own: a thin line, oblique stops, the
 * length over it. Level at height `at`, or `upright` at that distance from the left, read from the right.
 */
const dimensionMarkup = (a: number, b: number, at: number, metres: number, look: EditorLook, upright = false) => {
  const n = (v: number) => Math.round(v * 100) / 100;
  const length = look.units.length;
  const text = `${formatNumber(metres * length.scale, look.numberFormat)} ${length.symbol}`;
  const size = look.fontSize - 2;
  const label = (x: number, y: number, turn: string) =>
    `<text x="${n(x)}" y="${n(y)}"${turn} text-anchor="middle" font-size="${size}" fill="#616161">${escapeXml(text)}</text>`;
  const line = (x1: number, y1: number, x2: number, y2: number) =>
    `<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}"/>`;
  const stop = (v: number) => (upright ? line(at - 3, v + 3, at + 3, v - 3) : line(v - 3, at + 3, v + 3, at - 3));
  const middle = (a + b) / 2;
  // Upright, a link too short for its length written along it has it left out: the next would be under it
  const fits = !upright || Math.abs(b - a) > 0.5 * size * text.length;
  return (
    `<g stroke="#757575" stroke-width="0.75">` +
    (upright ? line(at, a, at, b) : line(a, at, b, at)) +
    stop(a) +
    stop(b) +
    `</g>` +
    (!fits
      ? ''
      : upright
        ? label(at - 3, middle, ` transform="rotate(-90 ${n(at - 3)} ${n(middle)})"`)
        : label(middle, at - 3, ''))
  );
};

/** Text as SVG text content */
const escapeXml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Guide lines as SVG markup across a figure of the given size: subtle, under everything */
export const guideMarkup = (lines: readonly GuideLine[], size: { readonly width: number; readonly height: number }) =>
  lines
    .map((g) => {
      const at = Math.round(g.at * 100) / 100;
      const [x1, y1, x2, y2] = g.axis === 'x' ? [at, 0, at, size.height] : [0, at, size.width, at];
      const style = g.extreme
        ? 'stroke="#8a8a8a" stroke-width="0.9" stroke-dasharray="5 4"'
        : 'stroke="#b4b4b4" stroke-width="0.75" stroke-dasharray="1.5 3"';
      return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" ${style}/>`;
    })
    .join('');

const FREE = { dx: false, dz: false, ry: false } as const;

/**
 * The copied nodes and members alone, as a paste carries them: no loads and no results. A copied
 * member's end nodes come along for its geometry, but only a copied node brings its support.
 */
export const copiedPart = (
  model: PlotModel,
  nodeIds: ReadonlySet<string>,
  memberIds: ReadonlySet<string>
): PlotModel => {
  const members = model.members.filter((m) => memberIds.has(m.id));
  const ends = new Set(members.flatMap((m) => [m.start, m.end]));
  return {
    nodes: model.nodes
      .filter((n) => nodeIds.has(n.id) || ends.has(n.id))
      .map((n) => (nodeIds.has(n.id) ? n : { ...n, fixity: FREE })),
    members,
    loads: [],
  };
};

/**
 * A sheet of figures of one model, as a student draws a homework: the same structure again and
 * again, each figure with its own layers (the loads, then each diagram). Every figure has the same
 * scale and frame, fitted to make room for all of them, so a node is at the same place in each.
 * `paper.width` is each figure's; its height follows the structure, up to `paper.maxHeight`.
 */
export const editorSheet = (
  model: EditorModel,
  look: EditorLook,
  figures: readonly ReadonlySet<PlotLayer>[],
  paper: { readonly width: number; readonly maxHeight: number; readonly padding: number },
  diagramScale?: DiagramScales,
  /** px kept at each figure's right for what the caller writes there */
  aside = 0
): EditorFigure[] => {
  const box = { ...paper, width: paper.width - aside };
  const all = new Set<PlotLayer>(figures.flatMap((layers) => [...layers]));
  // Laid out by plot, which sees its own part of the model alone: the loads beside it stand in for
  // themselves on their whole members, as tall as they are
  const own: PlotModel = {
    ...model,
    loads: [...model.loads, ...(model.asides ?? []).flatMap((aside) => aside.model.loads)],
  };
  const laid = model.extra
    ? // Added to, it is measured whole, in every figure: what is added may reach to any side
      fitScene(
        figures.flatMap((layers) => buildEditorScene(model, editorSceneOptions(look, layers, 1, diagramScale))),
        { width: box.width, maxHeight: box.maxHeight, padding: box.padding, fontSize: look.fontSize }
      )
    : layoutStructure(own, editorSceneOptions(look, all, 1, diagramScale), { ...box, fontSize: look.fontSize }).fit;
  // A model with no extent lays out at no size (or at no finite one): fitted as the editor fits it
  const drawn =
    Number.isFinite(laid.s) && Number.isFinite(laid.height) && laid.height > 0
      ? laid
      : editorFit(
          model,
          look,
          all,
          { width: box.width, height: box.maxHeight, padding: box.padding },
          { diagramScale }
        );
  const fit = { ...drawn, width: paper.width };
  return figures.map((layers) => ({ fit, scene: editorScene(model, look, layers, fit, diagramScale, drawn) }));
};

/* ── Previews of one node or member, as the dialogs show what they edit ─────────────────────── */

/** A node of the solver as the plot model has it, its support and its axes' turn included */
export const plotNodeOf = (node: Node, id = String(node.label)): PlotNode => ({
  id,
  x: node.coords[0],
  z: node.coords[2],
  fixity: { dx: node.bcs.has(DofID.Dx), dz: node.bcs.has(DofID.Dz), ry: node.bcs.has(DofID.Ry) },
  // As modelFromSolver reads a rotated node
  angle: node.hasLcs() ? Math.atan2(node.lcs[0][2], node.lcs[0][0]) : 0,
});

/** An element load of the solver as the plot model's loads on `member`: a point force and moment are two */
export const plotLoadsOf = (load: BeamElementLoad, member: string): PlotLoad[] => {
  if (load instanceof BeamElementUniformEdgeLoad) {
    const q = { fx: load.values[0] ?? 0, fz: load.values[1] ?? 0 };
    return [{ kind: 'distributed', member, start: q, end: q, local: load.lcs }];
  }
  if (load instanceof BeamElementTrapezoidalEdgeLoad) {
    const [sx, sz] = load.startValues;
    const [ex, ez] = load.endValues;
    return [{ kind: 'distributed', member, start: { fx: sx, fz: sz }, end: { fx: ex, fz: ez }, local: load.lcs }];
  }
  if (load instanceof BeamConcentratedLoad) {
    const [fx = 0, fz = 0, my = 0, at = 0] = load.values;
    return [
      ...(fx !== 0 || fz !== 0 ? [{ kind: 'pointForce', member, at, fx, fz, local: load.lcs } as const] : []),
      ...(my !== 0 ? [{ kind: 'pointMoment', member, at, my } as const] : []),
    ];
  }
  if (load instanceof BeamTemperatureLoad) {
    const [uniform = 0, bottom = 0, top = 0] = load.values;
    return [{ kind: 'temperature', member, uniform, gradient: bottom - top }];
  }
  return [];
};

/**
 * A dimension along a line in a figure: from `a` to `b` (model points), `offset` px to one side,
 * its value turned to read along it. Markup in the figure's px, to lay over it.
 */
export const alignedDimensionMarkup = (
  fit: Transform,
  a: { readonly x: number; readonly z: number },
  b: { readonly x: number; readonly z: number },
  offset: number,
  look: EditorLook
): string => {
  const [ax, ay] = [fit.s * a.x + fit.tx, fit.s * a.z + fit.ty];
  const [bx, by] = [fit.s * b.x + fit.tx, fit.s * b.z + fit.ty];
  const length = Math.hypot(bx - ax, by - ay);
  if (!(length > 1)) return '';
  const [ux, uy] = [(bx - ax) / length, (by - ay) / length];
  const [nx, ny] = [-uy * offset, ux * offset];
  const n = (v: number) => Math.round(v * 100) / 100;
  const tick = (x: number, y: number) =>
    `<line x1="${n(x - 3 * (ux + uy))}" y1="${n(y - 3 * (uy - ux))}" x2="${n(x + 3 * (ux + uy))}" y2="${n(y + 3 * (uy - ux))}"/>`;
  // Read as upright as it goes
  let angle = (Math.atan2(uy, ux) * 180) / Math.PI;
  if (angle > 90) angle -= 180;
  else if (angle <= -90) angle += 180;
  const [mx, my] = [(ax + bx) / 2 + nx, (ay + by) / 2 + ny];
  // The value on the side away from the line it measures
  const away = offset >= 0 ? 1 : -1;
  const r = (angle * Math.PI) / 180;
  const [tx, ty] = [mx + Math.sin(r) * 3 * away, my - Math.cos(r) * 3 * away];
  const metres = Math.hypot(b.x - a.x, b.z - a.z);
  const unit = look.units.length;
  const text = `${formatNumber(metres * unit.scale, look.numberFormat)} ${unit.symbol}`;
  return (
    `<g stroke="#757575" stroke-width="0.75">` +
    `<line x1="${n(ax + nx)}" y1="${n(ay + ny)}" x2="${n(bx + nx)}" y2="${n(by + ny)}"/>` +
    tick(ax + nx, ay + ny) +
    tick(bx + nx, by + ny) +
    `</g>` +
    `<text x="${n(tx)}" y="${n(ty)}" text-anchor="middle" dominant-baseline="${away > 0 ? 'auto' : 'hanging'}" ` +
    `transform="rotate(${n(angle)} ${n(tx)} ${n(ty)})" font-size="${look.fontSize - 2}" fill="#616161">${escapeXml(text)}</text>`
  );
};
