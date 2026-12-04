/**
 * Influence lines as @edubeam/plot draws them.
 *
 * Plot knows no influence lines, but it draws any piecewise cubic as a diagram, so each line is handed
 * over as a diagram of its own quantity: N, V or M as itself, a reaction as an N in the reactions' tone.
 * The dislocations are not plot's to draw, nor the deflected shape, whose step it would round into a
 * curve - the editor draws both over it.
 */
import { DofID, type Beam2D, type LoadCase } from '@edubeam/fem';
import {
  buildStructureScene,
  cleanPiecewise,
  fitPiece,
  maxAbs,
  type Anchor,
  type MemberResults,
  type Piecewise,
  type PlotLayer,
  type PlotModel,
  type SceneItem,
  type Tone,
} from '@edubeam/plot';
import { elementBreaks } from './elementSampling';
import {
  influenceAt,
  influenceDirection,
  influencePositions,
  isLengthOrdinate,
  type Influence,
  type InfluenceQuantity,
} from './influenceLine';
import { editorSceneOptions, type EditorLook, type EditorModel } from './plotDrawing';
import { dislocationItems, steppedShape } from './plotDislocations';

const ZERO: Piecewise = [];

/** A quantity along an element as the cubics between its breaks; `turned`, from its other end. */
const along = (element: Beam2D, loadCase: LoadCase, at: (x: number) => number, turned = false): Piecewise => {
  const { l } = element.computeGeo();
  const read = turned ? (x: number) => at(l - x) : at;
  const inner = elementBreaks(element, loadCase)
    .map((x) => (turned ? l - x : x))
    .filter((x) => x > 1e-6 && x < l - 1e-6);
  const bounds = [...new Set([0, ...inner, l])].sort((a, b) => a - b);

  return bounds.slice(1).map((x1, i) => fitPiece(read, bounds[i], x1, 3));
};

interface Slot {
  layer: 'N' | 'V' | 'M';
  tone: Tone | null;
}

const SLOTS: Readonly<Record<InfluenceQuantity, Slot>> = {
  N: { layer: 'N', tone: null },
  V: { layer: 'V', tone: null },
  M: { layer: 'M', tone: null },
  R: { layer: 'N', tone: 'reaction' },
  // a moment, with a moment's ordinate at its extreme
  RM: { layer: 'M', tone: 'reaction' },
};

/**
 * Items in another tone. A path that stands only while its text is placed - the ordinate at an extreme -
 * names that text itself, not a copy of it, so it is pointed at the text's own copy, or plot drops it.
 */
const retoned = (items: readonly SceneItem[], tone: Tone): SceneItem[] => {
  const texts = new Map<SceneItem, SceneItem>();
  for (const item of items) if (item.kind === 'text') texts.set(item, { ...item, tone });
  return items.map((item) => {
    if (item.kind === 'text') return texts.get(item)!;
    const requires = item.kind === 'path' && item.requires ? texts.get(item.requires) : undefined;
    return { ...item, tone, ...(requires ? { requires } : {}) } as SceneItem;
  });
};

export interface InfluenceScene {
  elements: readonly Beam2D[];
  loadCase: LoadCase;
  influence: Influence;
  /** px per unit ordinate, of the lines that are lengths and of those that are not */
  reach: { length: number; plain: number };
  /** Converts an ordinate that is a length into the unit on show */
  convertLength: (value: number) => number;
}

/**
 * The lines as scene items, to be drawn with the structure's own.
 *
 * Plot's diagrams have their sides by the member's own axes and an influence line's are up and down,
 * so a member whose z points up is handed over the other way round - as a diagram it is the same.
 */
export const influenceItems = (
  base: PlotModel,
  look: EditorLook,
  scale: number,
  { elements, loadCase, influence, reach, convertLength }: InfluenceScene
): SceneItem[] => {
  if (!loadCase.solved) return [];

  const quantities = new Set([...influence.lines.values()].map((source) => source.quantity));

  return [...quantities].flatMap((quantity) => {
    const isLength = isLengthOrdinate(quantity);
    const k = isLength ? reach.length : reach.plain;
    if (!(k > 0)) return [];

    const { layer, tone } = SLOTS[quantity];
    const members: PlotModel['members'][number][] = [];
    const results: Record<string, MemberResults> = {};

    for (const element of elements) {
      const id = String(element.label);
      const source = influence.lines.get(id);
      const member = base.members.find((m) => m.id === id);
      if (!member || source?.quantity !== quantity) continue;

      const geo = element.computeGeo();
      const turned = geo.dx < -1e-9 * geo.l;
      const line = along(element, loadCase, (x) => influenceAt(element, loadCase, source, x), turned);
      // under a twentieth of a pixel: a column that only shortens, or round-off
      if (maxAbs(line) * k < 0.05) continue;

      members.push(
        turned
          ? { ...member, start: member.end, end: member.start, hinges: [member.hinges[1], member.hinges[0]] }
          : member
      );
      results[id] = { N: ZERO, V: ZERO, M: ZERO, u: ZERO, w: ZERO, [layer]: cleanPiecewise(line, 1e-9 / k) };
    }
    if (members.length === 0) return [];

    const options = editorSceneOptions(
      {
        ...look,
        units: {
          ...look.units,
          force: { symbol: '', scale: isLength ? convertLength(1) : 1 },
          moment: { symbol: '', scale: convertLength(1) },
        },
        // a reaction's line is drawn upwards; a moment reaction's is in the moments' layer, on their side
        diagramStyle: quantity === 'R' ? { ...look.diagramStyle, normalOnDashedSide: false } : look.diagramStyle,
      },
      new Set<PlotLayer>([layer]),
      scale,
      { [layer]: k }
    );
    const items = buildStructureScene(
      { nodes: base.nodes, members, loads: [], results: { members: results, reactions: [] } },
      options
    ).filter((item) => item.group === layer);

    return tone ? retoned(items, tone) : items;
  });
};

/** A member's line for the readout at the pointer: the diagram it is handed over as, and how it is drawn */
export interface InfluenceReading {
  slot: 'N' | 'V' | 'M';
  tone: Tone;
  /** Which way positive ordinates are drawn, along the member's local z */
  side: 1 | -1;
  /** px per unit ordinate */
  k: number;
  text: (value: { left: number; right: number }) => string;
}

const TONES = { N: 'normal', V: 'shear', M: 'moment' } as const;

/** The model with every line in its slot, in the member's own direction, and how to read each. */
export const influenceReadings = (
  base: PlotModel,
  look: EditorLook,
  { elements, loadCase, influence, reach, convertLength }: InfluenceScene
): { model: PlotModel; lines: ReadonlyMap<string, InfluenceReading> } | null => {
  if (!loadCase.solved) return null;

  const members: Record<string, MemberResults> = {};
  const lines = new Map<string, InfluenceReading>();

  for (const element of elements) {
    const id = String(element.label);
    const source = influence.lines.get(id);
    if (!source) continue;

    const { layer: slot, tone } = SLOTS[source.quantity];
    const isLength = isLengthOrdinate(source.quantity);
    const line = along(element, loadCase, (x) => influenceAt(element, loadCase, source, x));
    members[id] = { N: ZERO, V: ZERO, M: ZERO, u: ZERO, w: ZERO, [slot]: line };

    const geo = element.computeGeo();
    const [nx, nz] = influenceDirection(element, source.quantity, look.diagramStyle);
    const write = (value: number) => look.numberFormat.format(Math.abs(value) < 5e-9 ? 0 : value);
    lines.set(id, {
      slot,
      tone: tone ?? TONES[slot],
      side: nx * -geo.dz + nz * geo.dx > 0 ? 1 : -1,
      k: isLength ? reach.length : reach.plain,
      text: ({ left, right }) => {
        const [a, b] = [left, right].map((value) => write(isLength ? convertLength(value) : value));
        const unit = isLength ? ` ${look.units.length.symbol}` : '';
        return `η = ${a === b ? a : `${a} → ${b}`}${unit}`;
      },
    });
  }

  return { model: { ...base, results: { members, reactions: [] } }, lines };
};

/**
 * An influence case as a sheet draws it: `loads` its movements, the diagram layers its lines, `w` its
 * deflected shape.
 */
export const influenceSheet = (
  base: PlotModel,
  look: EditorLook,
  scene: InfluenceScene,
  shapePxPerMetre: number,
  write: Parameters<typeof dislocationItems>[1]
): EditorModel => ({
  ...base,
  loads: scene.loadCase.prescribedBC.flatMap((bc) =>
    bc.active === false
      ? []
      : [
          {
            kind: 'prescribed' as const,
            node: String(bc.target),
            dx: bc.prescribedValues[DofID.Dx],
            dz: bc.prescribedValues[DofID.Dz],
            ry: bc.prescribedValues[DofID.Ry],
          },
        ]
  ),
  extra: ({ layers, scale }) => [
    ...(layers.has('loads') ? dislocationItems(scene.loadCase, write) : []),
    ...(layers.has('M') ? influenceItems(base, look, scale, scene) : []),
    ...(layers.has('w') && scene.loadCase.solved ? steppedShape(scene.elements, scene.loadCase, shapePxPerMetre) : []),
  ],
});

/** The layers those items are in, which the labels are placed by */
export const influenceLayers = (influence: Influence): PlotLayer[] => [
  ...new Set([...influence.lines.values()].map((source) => SLOTS[source.quantity].layer)),
];

/** How far the lines reach, for a fit to make room for */
export const influenceAnchors = ({ elements, loadCase, influence, reach }: InfluenceScene, look: EditorLook) =>
  !loadCase.solved
    ? []
    : elements.flatMap((element): Anchor[] => {
        const source = influence.lines.get(String(element.label));
        if (!source) return [];

        const geo = element.computeGeo();
        const start = element.domain.nodes.get(element.nodes[0])!.coords;
        const [nx, nz] = influenceDirection(element, source.quantity, look.diagramStyle);
        const k = isLengthOrdinate(source.quantity) ? reach.length : reach.plain;

        return influencePositions(element, loadCase).map((x) => {
          const value = influenceAt(element, loadCase, source, x) * k;
          // and a label past it
          const out = value + Math.sign(value) * 3 * look.fontSize;
          return {
            x: start[0] + (geo.dx / geo.l) * x,
            z: start[2] + (geo.dz / geo.l) * x,
            dx: nx * out,
            dy: nz * out,
          };
        });
      });
