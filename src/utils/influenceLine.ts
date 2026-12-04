import {
  BeamConcentratedDeformation,
  DofID,
  type Beam2D,
  type LoadCase,
  type Node,
  type PrescribedDisplacement,
} from '@edubeam/fem';
import { elementBreaks, samplesAlong } from './elementSampling';
import type { DiagramStyle } from './diagramStyle';

/** What an influence line is the influence line of. */
export type InfluenceQuantity = 'N' | 'V' | 'M' | 'R' | 'RM';

/**
 * The one released quantity an influence case is about, and what a displacement in it is divided by
 * to be the influence line's ordinate.
 *
 * By Müller-Breslau, where a unit force acts down at a point, the quantity is the point's downward
 * displacement over the size of the imposed movement - with the sign of the movement's work partner.
 * The internal forces' own dislocations (opening, the right side down, tension below) come out
 * positive as they stand; a support moves with its reaction, so a reaction takes the opposite sign -
 * except a vertical one, which is positive upwards while the solver's axis points down.
 */
export interface InfluenceSource {
  quantity: InfluenceQuantity;
  /** Signed: the ordinate is the downward displacement divided by this. */
  divisor: number;
}

/** Why there is no one quantity to read: nothing imposed yet, or more than one movement at once. */
export type InfluenceProblem = 'none' | 'several';

const NEGLIGIBLE = 1e-12;

/** The components that are really there, leaving out the residue of turning them into other axes. */
const present = <T>(components: [T, number][]) => {
  const largest = components.reduce((max, [, value]) => Math.max(max, Math.abs(value)), 0);
  return components.filter(([, value]) => Math.abs(value) > largest * NEGLIGIBLE);
};

/** The direction a support's degree of freedom points in, in global x and z. */
const directionOf = (node: Node, dof: DofID): [number, number] => {
  const unit: [number, number] = dof === DofID.Dx ? [1, 0] : [0, 1];
  if (!node.hasLcs()) return unit;

  const axis = node.lcs[dof === DofID.Dx ? 0 : 2];
  return [axis[0], axis[2]];
};

/**
 * How a clamp's moment, as the solver has it, reads as the moment in the one member it holds - sagging
 * positive, the member taken left to right as its diagram is: a member's own moment at its start is the
 * reaction turned round, at its end the reaction as it is. With several members, or none, the solver's.
 */
const asMemberMoment = (node: Node): 1 | -1 => {
  const label = String(node.label);
  const members = [...node.domain.elements.values()].filter((e) => e.nodes.map(String).includes(label));
  if (members.length !== 1) return 1;

  const [member] = members;
  const { dx, l } = member.computeGeo();
  const atStart = String(member.nodes[0]) === label;
  const turned = dx < -1e-9 * l;
  return atStart !== turned ? -1 : 1;
};

/**
 * Reactions are positive upwards; one with no vertical part, along +x; a moment, as the moment in the
 * member at the clamp - so that a clamp's line is the line of the moment there, whichever end it holds.
 */
export const ofReaction = (node: Node, dof: DofID, value: number): InfluenceSource => {
  if (dof === DofID.Ry) return { quantity: 'RM', divisor: -value * asMemberMoment(node) };

  const [x, z] = directionOf(node, dof);
  const positive = Math.abs(z) > 1e-9 ? z < 0 : x > 0;
  return { quantity: 'R', divisor: positive ? -value : value };
};

/** How the diagrams are drawn, which says which way the line's positive ordinates go */
interface DiagramSides {
  readonly normalOnDashedSide: boolean;
  readonly shearOnDashedSide: boolean;
  readonly momentOnTensionSide: boolean;
}

/**
 * The unit release [Δu, Δw, Δφ] whose deflected shape is the influence line as it is drawn: with
 * positive ordinates up, the shape moves up where they are positive, and the movement is against its axis.
 */
export const unitRelease = (quantity: 'N' | 'V' | 'M', style: DiagramSides): [number, number, number] => {
  const down = { N: style.normalOnDashedSide, V: style.shearOnDashedSide, M: style.momentOnTensionSide }[quantity];
  const unit = down ? 1 : -1;
  return [quantity === 'N' ? unit : 0, quantity === 'V' ? unit : 0, quantity === 'M' ? unit : 0];
};

/**
 * The unit movement of a support whose deflected shape is the influence line of its reaction as it is
 * drawn: up, or along +x for one that is level; a turn whose shape lies on the side a positive moment
 * is drawn on. The way asked for where the support holds it, or else the first it does.
 */
export const unitSettlement = (
  node: Node,
  style: Pick<DiagramSides, 'momentOnTensionSide'>,
  wanted: DofID = DofID.Dz
): { dof: DofID; value: number } | null => {
  const dof = [wanted, DofID.Dz, DofID.Dx, DofID.Ry].find((d) => node.bcs.has(d));
  if (dof === undefined) return null;
  const sign = Math.sign(ofReaction(node, dof, 1).divisor);
  // the shape moves down where ordinates are positive and drawn downwards, as a moment's are
  if (dof === DofID.Ry) return { dof, value: style.momentOnTensionSide ? sign : -sign };
  return { dof, value: -sign };
};

const ofPrescribed = (bc: PrescribedDisplacement): InfluenceSource[] => {
  const node = bc.domain.nodes.get(bc.target);
  if (!node) return [];

  return present(
    [DofID.Dx, DofID.Dz, DofID.Ry]
      .filter((dof) => node.bcs.has(dof))
      .map((dof): [DofID, number] => [dof, Number(bc.prescribedValues[dof] ?? 0)])
  ).map(([dof, value]) => ofReaction(node, dof, value));
};

const ofDeformation = (load: BeamConcentratedDeformation): InfluenceSource[] => {
  if (!load.domain.elements.has(load.target)) return [];

  const { du, dw, dphi } = load.getLocalIntensities();
  return present<InfluenceQuantity>([
    ['N', du],
    ['V', dw],
    ['M', dphi],
  ]).map(([quantity, divisor]) => ({ quantity, divisor }));
};

/** The influence lines of a case: of each element, what its line is of. */
export interface Influence {
  lines: ReadonlyMap<string, InfluenceSource>;
  /** Why something is without a line: nothing is imposed at all, or a structure has several movements. */
  problem: InfluenceProblem | null;
}

export const NO_INFLUENCE: Influence = { lines: new Map(), problem: 'none' };

/** For each node, the structure it is part of: nodes joined by elements, however far, share one. */
const structures = (domain: LoadCase['domain']) => {
  const parent = new Map<string, string>();
  const root = (label: string): string => {
    let at = label;
    while (parent.has(at)) at = parent.get(at)!;
    return at;
  };

  for (const element of domain.elements.values()) {
    const [first, ...others] = element.nodes.map((label) => root(String(label)));
    for (const other of others) if (root(other) !== root(first)) parent.set(root(other), root(first));
  }

  return root;
};

/**
 * What each structure's imposed movements release, where there is exactly one. With two at once the
 * deflected shape is a sum of two influence lines and the line of neither - but structures that do
 * not touch, a copy drawn for comparison say, have nothing to do with each other: each has its own.
 */
export const influenceOf = (loadCase: LoadCase): Influence => {
  const { domain } = loadCase;
  const root = structures(domain);
  const imposed = new Map<string, (InfluenceSource | null)[]>();
  const at = (node: unknown, sources: (InfluenceSource | null)[]) => {
    const key = root(String(node));
    imposed.set(key, [...(imposed.get(key) ?? []), ...sources]);
  };

  for (const load of loadCase.elementLoadList) {
    const element = domain.elements.get(load.target);
    if (load.active === false || !element) continue;
    // anything else bends the structure as well, and the shape is then no influence line
    at(element.nodes[0], load instanceof BeamConcentratedDeformation ? ofDeformation(load) : [null]);
  }
  for (const load of loadCase.nodalLoadList) if (load.active !== false) at(load.target, [null]);
  for (const bc of loadCase.prescribedBC) if (bc.active !== false) at(bc.target, ofPrescribed(bc));

  const lines = new Map<string, InfluenceSource>();
  for (const element of domain.elements.values()) {
    const sources = imposed.get(root(String(element.nodes[0]))) ?? [];
    if (sources.length === 1 && sources[0]) lines.set(String(element.label), sources[0]);
  }

  const all = [...imposed.values()].filter((sources) => sources.length > 0);
  const several = all.some((sources) => sources.length > 1 || !sources[0]);
  return { lines, problem: several ? 'several' : lines.size === 0 ? 'none' : null };
};

/** The ordinate at a distance along an element: the effect there of a unit force acting down. */
export const influenceAt = (element: Beam2D, loadCase: LoadCase, source: InfluenceSource, x: number): number =>
  element.computeGlobalDeflAt(loadCase, x).w / source.divisor;

/** A moment and a moment reaction are lengths (a moment per unit force); the rest have no unit. */
export const isLengthOrdinate = (quantity: InfluenceQuantity) => quantity === 'M' || quantity === 'RM';

/** Which diagram's colours the line takes. */
export const influenceClass = (quantity: InfluenceQuantity) =>
  ({ N: 'normal', V: 'shear', M: 'moment', R: 'influence-reaction', RM: 'influence-reaction' })[quantity];

/**
 * The unit direction, in global x and z, positive ordinates are drawn in: across the member, to the
 * side that is up - or down, for a moment or a moment reaction and for what the diagram settings turn over. A member
 * standing upright has no upper side, so there down is the side of the dashed line.
 */
export const influenceDirection = (
  element: Beam2D,
  quantity: InfluenceQuantity,
  style: Pick<DiagramStyle, 'normalOnDashedSide' | 'shearOnDashedSide' | 'momentOnTensionSide'>
): [number, number] => {
  const geo = element.computeGeo();
  // a moment reaction is a moment as well, drawn where a moment in the member at the support would be
  const down =
    ((quantity === 'M' || quantity === 'RM') && style.momentOnTensionSide) ||
    (quantity === 'N' && style.normalOnDashedSide) ||
    (quantity === 'V' && style.shearOnDashedSide);

  // the dashed line's side
  let [x, z] = [-geo.dz / geo.l, geo.dx / geo.l];
  if (z < -1e-9) [x, z] = [-x, -z];

  return down ? [x, z] : [-x, -z];
};

/** Distances along an element the line is drawn through, either side of each break. */
export const influencePositions = (element: Beam2D, loadCase: LoadCase): number[] =>
  samplesAlong(element.computeGeo().l, elementBreaks(element, loadCase), 24, 8);

/**
 * One over the largest ordinate, whichever sign: of all the lines that are lengths, and of all those
 * that are not, so that lines drawn side by side for comparison are drawn to one scale.
 */
export const influenceScales = (elements: Iterable<Beam2D>, loadCase: LoadCase, { lines }: Influence) => {
  const largest = { length: 0, plain: 0 };

  for (const element of elements) {
    const source = lines.get(String(element.label));
    if (!source) continue;

    const kind = isLengthOrdinate(source.quantity) ? 'length' : 'plain';
    for (const x of influencePositions(element, loadCase))
      largest[kind] = Math.max(largest[kind], Math.abs(influenceAt(element, loadCase, source, x)));
  }

  const scale = (value: number) => (value > 1e-12 ? 1 / value : 0);
  return { length: scale(largest.length), plain: scale(largest.plain) };
};

/**
 * Where the line is worth a number: the ends, both sides of each break, and where it turns. A turn is
 * a peak among the samples, then narrowed down to; a break's two sides are one where they agree.
 */
export const labelPositions = (element: Beam2D, loadCase: LoadCase, source: InfluenceSource): number[] => {
  const length = element.computeGeo().l;
  const at = (x: number) => influenceAt(element, loadCase, source, x);
  const xs = influencePositions(element, loadCase);
  const values = xs.map(at);
  const largest = Math.max(...values.map(Math.abs));
  if (!(largest > 0)) return [];

  const found = [0, length];

  for (const b of elementBreaks(element, loadCase).filter((x) => x > 1e-6 && x < length - 1e-6)) {
    const [before, after] = [at(b - 1e-7), at(b + 1e-7)];
    found.push(b - 1e-7);
    if (Math.abs(after - before) > 1e-5 * largest) found.push(b + 1e-7);
  }

  for (let i = 1; i < xs.length - 1; i++) {
    // a hair's step is the two sides of a break, which have their labels
    if (xs[i] - xs[i - 1] < 1e-6 || xs[i + 1] - xs[i] < 1e-6) continue;
    const [a, b, c] = [values[i - 1], values[i], values[i + 1]];
    if ((b - a) * (c - b) >= 0 || Math.abs(b) < 1e-6 * largest) continue;

    const sign = b > a ? 1 : -1;
    let [low, high] = [xs[i - 1], xs[i + 1]];
    for (let k = 0; k < 60; k++) {
      const [p, q] = [low + (high - low) / 3, high - (high - low) / 3];
      if (sign * at(p) < sign * at(q)) low = p;
      else high = q;
    }
    found.push((low + high) / 2);
  }

  return found.sort((a, b) => a - b);
};
