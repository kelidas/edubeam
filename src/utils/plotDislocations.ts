/**
 * Imposed movements and what they do, as scene items of @edubeam/plot, which knows neither: the
 * release at a section with its arrows, and a deflected shape that steps at it. Drawn as the editor
 * draws them (see ElementConcentratedDeformation.vue), in pixels about the section.
 */
import { BeamConcentratedDeformation, type Beam2D, type LoadCase } from '@edubeam/fem';
import type { Anchor, SceneItem } from '@edubeam/plot';
import { influencePositions } from './influenceLine';
import { EDITOR_SIZES } from './plotDrawing';

type Vec = readonly [number, number];
type PlotSegment = Extract<SceneItem, { kind: 'path' }>['segments'][number];

/** Where in plot's paint order, which it does not export: see its LAYERS */
const LAYERS = { deformed: 3, load: 7, label: 9 } as const;

const HINGE = 6;
const ROLLER_SPACING = 14;
const PLATE_GAP = HINGE + 1.5;
const PLATE_HALF = ROLLER_SPACING + HINGE + 3;
const ARROW_ASIDE = PLATE_GAP + 8;
const SHAFT = 40;
const RING = 18;
const RING_ASIDE = 8;

const at = (element: Beam2D, x: number) => {
  const geo = element.computeGeo();
  const start = element.domain.nodes.get(element.nodes[0])!.coords;
  return { x: start[0] + (geo.dx / geo.l) * x, z: start[2] + (geo.dz / geo.l) * x };
};

/** Where the sections released are, m */
export const dislocationPlaces = (loadCase: LoadCase): { x: number; z: number }[] =>
  loadCase.elementLoadList.flatMap((load) => {
    const element = load.domain.elements.get(load.target) as Beam2D | undefined;
    return load instanceof BeamConcentratedDeformation && load.active !== false && element
      ? [at(element, load.values[3])]
      : [];
  });

/** The releases of a case, each with its arrows and the size of its movement. */
export const dislocationItems = (
  loadCase: LoadCase,
  write: (value: number, kind: 'length' | 'rotation') => string
): SceneItem[] =>
  loadCase.elementLoadList.flatMap((load, index): SceneItem[] => {
    if (!(load instanceof BeamConcentratedDeformation) || load.active === false) return [];
    const element = load.domain.elements.get(load.target) as Beam2D | undefined;
    if (!element) return [];

    const geo = element.computeGeo();
    const along: Vec = [geo.dx / geo.l, geo.dz / geo.l];
    const across: Vec = [-along[1], along[0]];
    const section = at(element, load.values[3]);
    const { du, dw, dphi } = load.getLocalIntensities();

    /** A point so many pixels along and across the element from the section */
    const p = (u: number, v: number): Anchor => ({
      ...section,
      dx: along[0] * u + across[0] * v,
      dy: along[1] * u + across[1] * v,
    });
    const base = { group: 'loads', entity: `elementLoad:${index}`, tone: 'load' as const };
    const line = (points: readonly Anchor[], extra: object = {}): SceneItem => ({
      ...base,
      kind: 'path',
      layer: LAYERS.load,
      width: EDITOR_SIZES.pointShaft,
      segments: points.map((point, i): PlotSegment => ({ op: i === 0 ? 'M' : 'L', p: point })),
      ...extra,
    });
    const filled = (points: readonly Anchor[], fill: 'tone' | 'paper'): SceneItem => ({
      ...base,
      kind: 'path',
      layer: LAYERS.load,
      width: 0,
      fill,
      segments: [...points.map((point, i): PlotSegment => ({ op: i === 0 ? 'M' : 'L', p: point })), { op: 'Z' }],
    });
    const circle = (u: number, v: number): SceneItem => ({
      ...base,
      kind: 'circle',
      layer: LAYERS.load,
      at: p(u, v),
      r: HINGE,
      width: 2,
      fill: 'paper',
    });
    const text = (u: number, v: number, value: string): SceneItem => ({
      ...base,
      kind: 'text',
      layer: LAYERS.label,
      at: p(u, v),
      text: value,
      align: 'middle',
      baseline: 'middle',
      priority: 5,
      alternatives: [
        { at: p(u, -v), align: 'middle', baseline: 'middle' },
        { at: p(-u, v), align: 'middle', baseline: 'middle' },
        { at: p(-u, -v), align: 'middle', baseline: 'middle' },
      ],
    });
    /** A dashed arrow, as a movement is no force, from a point in a direction, both in the element's axes */
    const arrow = ([u, v]: Vec, [tu, tv]: Vec): SceneItem[] => {
      const on = (s: number, side = 0): Anchor => p(u + tu * s - tv * side, v + tv * s + tu * side);
      const { pointHead: head, pointHeadWidth: wide } = EDITOR_SIZES;
      return [
        line([on(0), on(SHAFT)], { dash: '6 4', cap: 'butt' }),
        filled([on(SHAFT + head), on(SHAFT, wide / 2), on(SHAFT, -wide / 2)], 'tone'),
      ];
    };
    /** Two plates with rollers between them, along the way the faces pass each other */
    const plate = (travelsAlong: boolean): SceneItem[] => {
      const q = (t: number, n: number): Anchor => (travelsAlong ? p(t, n) : p(n, t));
      return [
        filled(
          [q(-PLATE_HALF, -PLATE_GAP), q(PLATE_HALF, -PLATE_GAP), q(PLATE_HALF, PLATE_GAP), q(-PLATE_HALF, PLATE_GAP)],
          'paper'
        ),
        ...[PLATE_GAP, -PLATE_GAP].map((n) => line([q(-PLATE_HALF, n), q(PLATE_HALF, n)], { width: 2 })),
        ...[-ROLLER_SPACING, 0, ROLLER_SPACING].map((t) => (travelsAlong ? circle(t, 0) : circle(0, t))),
      ];
    };

    const items: SceneItem[] = [];
    if (du !== 0) {
      const sign = Math.sign(du);
      items.push(...arrow([0, ARROW_ASIDE], [-sign, 0]), ...arrow([0, -ARROW_ASIDE], [sign, 0]), ...plate(true));
      items.push(text(SHAFT + 18, -ARROW_ASIDE - 14, write(Math.abs(du), 'length')));
    }
    if (dw !== 0) {
      const sign = Math.sign(dw);
      items.push(...arrow([-ARROW_ASIDE, 0], [0, -sign]), ...arrow([ARROW_ASIDE, 0], [0, sign]), ...plate(false));
      items.push(text(ARROW_ASIDE + 22, SHAFT * sign, write(Math.abs(dw), 'length')));
    }
    if (dphi !== 0) {
      const sign = Math.sign(dphi);
      const { pointHead: head, pointHeadWidth: wide } = EDITOR_SIZES;
      for (const side of [-1, 1]) {
        const u = side * RING_ASIDE;
        const end = -sign * RING;
        items.push({
          ...base,
          kind: 'path',
          layer: LAYERS.load,
          width: EDITOR_SIZES.pointShaft,
          segments: [
            { op: 'M', p: p(u, -end) },
            { op: 'A', r: RING, large: false, clockwise: sign > 0 === side < 0, center: p(u, 0), p: p(u, end) },
          ],
        });
        // from the end of the half circle on, back toward the section
        items.push(filled([p(u - side * head, end), p(u, end + wide / 2), p(u, end - wide / 2)], 'tone'));
      }
      items.push(circle(0, 0));
      items.push(text(RING + RING_ASIDE + 12, -RING, write(Math.abs(dphi), 'rotation')));
    }

    return items;
  });

/** The deflected shape through its own points, straight between them, so that a step stays a step. */
export const steppedShape = (elements: readonly Beam2D[], loadCase: LoadCase, pxPerMetre: number): SceneItem[] =>
  elements.map((element) => ({
    kind: 'path',
    group: 'w',
    entity: `member:${element.label}`,
    layer: LAYERS.deformed,
    tone: 'deformed',
    width: 2.25,
    segments: influencePositions(element, loadCase).map((x, i): PlotSegment => {
      const moved = element.computeGlobalDeflAt(loadCase, x);
      return {
        op: i === 0 ? 'M' : 'L',
        p: { ...at(element, x), dx: moved.u * pxPerMetre, dy: moved.w * pxPerMetre },
      };
    }),
  }));
