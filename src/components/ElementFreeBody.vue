<script setup lang="ts">
import { computed, ref } from 'vue';
import type { Beam2D, LoadCase } from '@edubeam/fem';
import { useAppStore } from '../store/app';
import { useProjectStore } from '../store/project';
import { useViewerStore } from '../store/viewer';
import { elementEquilibrium } from '../utils/elementEquilibrium';
import { substitutedValue, type ShownSum, type ShownTerm } from '../utils/equilibriumSums';
import { equilibriumMode as mode } from '../utils/nodeEquilibrium';
import { resultScales, withoutRoundOff } from '../utils/exportResults';
import { reachAlong, standsOut } from '@/utils/loadReach';
import { EDITOR_SIZES } from '../utils/plotDrawing';
import { themedColors, useThemeName } from '../utils/theme';
import EquilibriumSums from './EquilibriumSums.vue';
import {
  elementAxes,
  elementEndForces,
  elementHinges,
  elementLoadShapes,
  type FreeBodySystem,
} from '../utils/freeBody';
import {
  forceArrow,
  freeDirection,
  labelBeyond,
  momentArc,
  textCorners,
  unit,
  viewBoxAround,
  type Label,
  type Vec,
} from '../utils/freeBodyDrawing';

/**
 * An element cut out of the structure: drawn as the model has it, with its loads, and with what its
 * two nodes do to it - the end forces tab's total vector - as arrows at its ends. Below, its three
 * sums written out, in the form the node's equilibrium has.
 *
 * The end forces are the tab's: positive along the axes and counter-clockwise at both ends, rather
 * than N, V and M, and in the solver's axes as everything in this widget.
 */
const props = defineProps<{
  element: Beam2D;
  loadCase: LoadCase;
  system: FreeBodySystem;
}>();

const appStore = useAppStore();
const projectStore = useProjectStore();
const viewerStore = useViewerStore();
const themeName = useThemeName();
const colors = computed(() => themedColors(viewerStore.colors, themeName.value));
/** An end's two forces and its moment, in the colours the node's equilibrium gives its own. */
const endColors = computed(() => [colors.value.normalForce, colors.value.shearForce, colors.value.bendingMoment]);
const hovered = ref<string | null>(null);
const faded = (key: string) => hovered.value !== null && hovered.value !== key;

/** Two decimals, as on the drawing; a value that rounds to nothing is a plain 0, never -0 */
const shown = (value: number) => appStore.numberFormatter.format(Math.round(value * 100) / 100 || 0);
const show = (value: number, unit: 'force' | 'moment' | 'intensity') =>
  shown(
    unit === 'force'
      ? appStore.convertForce(value)
      : unit === 'moment'
        ? appStore.convertMoment(value)
        : appStore.convertForceDistance(value)
  );
const units = computed(() => {
  const distributed = shapes.value.some((shape) => shape.kind === 'distributed');
  return [appStore.units.Force, appStore.units.Moment, ...(distributed ? [appStore.units.ForceDistance] : [])];
});

/** Half the drawn element, in drawing units: drawn the same size whatever its length. */
const HALF = 130;
const ARC = 24;
/** The tallest a distributed load is drawn, and the shortest of its arrows that still shows. */
const BAND = 46;
const BAND_MIN = 10;
/** The least a load that varies is drawn at its larger end, so that its slope shows */
const SLOPE_MIN = 30;
/** Shorter than this an arrow is all head: the outline alone shows the load there */
const ARROW_MIN = 11;
/** Between one load and the next past it, for the first one's number */
const LABEL_ROOM = 18;
const FONT = 14;
const SUB_FONT = 10;
const LABEL_FONT = 14;
/** Every arrow of an unknown, and of a load, as long as the node's equilibrium draws its own. */
const ARROW = EDITOR_SIZES.pointArrow + 8;

const axes = computed(() => elementAxes(props.element));
const along = computed<Vec>(() => ({ x: axes.value.along.x, y: axes.value.along.z }));
const normal = computed<Vec>(() => ({ x: axes.value.normal.x, y: axes.value.normal.z }));
const length = computed(() => props.element.computeGeo().l);

const ends = computed<[Vec, Vec]>(() => [
  { x: -HALF * along.value.x, y: -HALF * along.value.y },
  { x: HALF * along.value.x, y: HALF * along.value.y },
]);

/** A point on the drawn element, given in metres from its first node. */
const pointAt = (x: number): Vec => {
  const t = length.value > 0 ? x / length.value : 0;
  const [a, b] = ends.value;

  return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
};

/** Away from the element at each of its ends. */
const outward = (end: number): Vec => (end === 0 ? { x: -along.value.x, y: -along.value.y } : along.value);

/** The two directions everything is split into: along and across the element, or x and z. */
const directions = computed<[Vec, Vec]>(() =>
  props.system === 'local'
    ? [along.value, normal.value]
    : [
        { x: 1, y: 0 },
        { x: 0, y: 1 },
      ]
);

/** Rounding left by the solve is nothing, measured against the whole structure's largest values. */
const scales = computed(() => resultScales(projectStore.solver));
const forces = computed(() =>
  elementEndForces(props.element, props.loadCase, props.system).map((f) => ({
    fx: withoutRoundOff(f.fx, scales.value.force),
    fz: withoutRoundOff(f.fz, scales.value.force),
    m: withoutRoundOff(f.m, scales.value.moment),
  }))
);
/** The node's name, marking what acts at that end: X₁, Z₁, M₁. */
const subs = computed(() => props.element.nodes.map(String));
const shapes = computed(() => elementLoadShapes(props.element, props.loadCase, props.system));
const hinges = computed(() => elementHinges(props.element));

const largestIntensity = computed(() =>
  Math.max(
    0,
    ...shapes.value.flatMap((s) =>
      s.kind === 'distributed' ? [s.start.fx, s.start.fz, s.end.fx, s.end.fz].map(Math.abs) : []
    )
  )
);

interface Text {
  key: string;
  label: Label;
  text: string;
}

/**
 * In symbols everything unknown is drawn the way it counts positive; in values the way it acts, with
 * its size. A released end carries no moment to draw.
 */
const turned = (value: number) => (mode.value === 'values' && value < 0 ? -1 : 1);
const named = (letter: string, end: number, value: number, unit: 'force' | 'moment') =>
  mode.value === 'symbols'
    ? { letter, sub: subs.value[end], text: `${letter}${subs.value[end]}` }
    : { letter: '', sub: '', text: show(Math.abs(value), unit) };

const endArrows = computed(() =>
  ends.value.flatMap((point, end) =>
    (['fx', 'fz'] as const).map((axis, i) => {
      const value = forces.value[end][axis];
      const sign = turned(value);
      const direction = { x: directions.value[i].x * sign, y: directions.value[i].y * sign };
      // one pointing back at the element is drawn arriving, so it stays off the element
      const arriving = direction.x * outward(end).x + direction.y * outward(end).y < -1e-9;
      // a moment's arc round the end keeps the forces outside it
      const off = hinges.value[end] ? 0 : ARC + 4;
      const away = arriving ? { x: -direction.x, y: -direction.y } : direction;
      const from = { x: point.x + away.x * off, y: point.y + away.y * off };

      return {
        key: `${axis}${end}`,
        end,
        away,
        color: endColors.value[i],
        ...forceArrow(from, direction, ARROW, arriving),
        ...named(i === 0 ? 'X' : 'Z', end, value, 'force'),
      };
    })
  )
);

const endArcs = computed(() =>
  ends.value.flatMap((point, end) => {
    if (hinges.value[end]) return [];
    const m = forces.value[end].m;

    // the number goes where neither the element nor an arrow at this end already is
    const taken = [
      { x: -outward(end).x, y: -outward(end).y },
      ...endArrows.value.filter((a) => a.end === end).map((a) => a.away),
      unit({ x: -1, y: -1 }),
    ];

    return [
      {
        key: `m${end}`,
        center: point,
        radius: ARC,
        color: endColors.value[2],
        ...momentArc(point, ARC, turned(m) > 0, freeDirection(taken)),
        ...named('M', end, m, 'moment'),
      },
    ];
  })
);

/**
 * A load's number past `point`, at x along the element. Where the arrow of a force at an end runs, it
 * stands outside that arrow, and outside the moment's arc.
 */
const loadLabel = (point: Vec, x: number, past: Vec, gap: number): Label => {
  const end = [0, length.value].findIndex((at) => Math.abs(x - at) <= 1e-9 * length.value);
  const crossed = endArrows.value.some((a) => {
    if (a.end !== end) return false;
    const from = { x: point.x + gap * past.x - ends.value[end].x, y: point.y + gap * past.y - ends.value[end].y };
    const out = from.x * a.away.x + from.y * a.away.y;
    const beside = Math.abs(from.x * a.away.y - from.y * a.away.x);
    return out > 0 && out < ARC + 4 + ARROW + 2 * FONT && beside < FONT;
  });
  if (!crossed) return labelBeyond(point, past, gap);

  return labelBeyond(
    { x: point.x + 12 * past.x, y: point.y + 12 * past.y },
    outward(end),
    hinges.value[end] ? 8 : ARC + 4
  );
};

/**
 * A distributed component across the element is a row of arrows arriving at it, each as long as
 * the intensity there, with their tails joined; one along the element is a line beside it with
 * arrowheads pointing the way it pushes.
 */
const bands = computed(() => {
  // What is drawn already on each side of the element, and how far out it reaches: the next goes past it
  const placed: { side: number; from: number; to: number; reach: number }[] = [];
  const place = (side: number, { from, to }: { from: number; to: number }, height: number): number => {
    const under = placed.filter((p) => p.side === side && Math.min(p.to, to) - Math.max(p.from, from) > 1e-9);
    const off = Math.max(0, ...under.map((p) => p.reach));
    placed.push({ side, from, to, reach: off + height });
    return off;
  };

  return shapes.value.flatMap((shape, s) => {
    if (shape.kind !== 'distributed') return [];

    const a = pointAt(shape.from);
    const b = pointAt(shape.to);
    const span = Math.hypot(b.x - a.x, b.y - a.y);
    const count = Math.max(2, Math.round(span / 26) + 1);

    return (['fx', 'fz'] as const).flatMap((key, i) => {
      const qa = shape.start[key];
      const qb = shape.end[key];
      if (Math.max(Math.abs(qa), Math.abs(qb)) <= largestIntensity.value * 1e-9) return [];

      const axis = directions.value[i];
      const parallel = Math.abs(axis.x * along.value.x + axis.y * along.value.y) > 0.9;
      const uniform = Math.abs(qa - qb) <= Math.max(Math.abs(qa), Math.abs(qb)) * 1e-9;

      if (parallel) {
        // beside the element on the side the other component's arrows point to, away from their tails
        const other = shape.start[key === 'fx' ? 'fz' : 'fx'] + shape.end[key === 'fx' ? 'fz' : 'fx'];
        const otherAxis = directions.value[1 - i];
        const toward = Math.sign(other * (otherAxis.x * normal.value.x + otherAxis.y * normal.value.y)) || -1;
        const off = 18 + place(toward, shape, 18 + LABEL_ROOM);
        const side = { x: normal.value.x * off * toward, y: normal.value.y * off * toward };
        const from = { x: a.x + side.x, y: a.y + side.y };
        const to = { x: b.x + side.x, y: b.y + side.y };
        const sign = Math.sign(qa || qb);
        const direction = { x: axis.x * sign, y: axis.y * sign };
        const heads = Array.from({ length: Math.max(2, count - 1) }, (_, k) => {
          const t = (k + 1) / Math.max(2, count - 1 + 1);
          const at = { x: from.x + t * (to.x - from.x), y: from.y + t * (to.y - from.y) };
          return forceArrow(at, direction, 10, true).head;
        });
        // off the middle, where a point load usually sits and the band across has its number
        const middle = { x: from.x + 0.7 * (to.x - from.x), y: from.y + 0.7 * (to.y - from.y) };
        const away = unit(side);
        const texts: Text[] = uniform
          ? [{ key: 'q', label: labelBeyond(middle, away, 8), text: show(Math.abs(qa), 'intensity') }]
          : [
              { key: 'qa', label: loadLabel(from, shape.from, away, 8), text: show(Math.abs(qa), 'intensity') },
              { key: 'qb', label: loadLabel(to, shape.to, away, 8), text: show(Math.abs(qb), 'intensity') },
            ];

        return [
          {
            key: `d${s}${i}`,
            line: { from, to },
            arrows: [],
            heads,
            outline: '',
            fill: '',
            texts,
            area: [from, to],
            axis: normal.value,
            from: shape.from,
            to: shape.to,
          },
        ];
      }

      const arrows = [];
      const tails: Vec[] = [];
      // Straight out from the element, whatever angle its arrows meet it at: what counts is their reach across it
      const larger = Math.abs(qa) > Math.abs(qb) ? qa : qb;
      const across = (axis.x * normal.value.x + axis.y * normal.value.y) * Math.sign(larger);
      const side = -Math.sign(across);
      // One that varies is in proportion to its larger end, the shortest arrows too: a straight line of tails
      const scaled = BAND_MIN + ((BAND - BAND_MIN) * Math.abs(larger)) / largestIntensity.value;
      const largest = uniform ? scaled : Math.max(scaled, SLOPE_MIN);
      const lengthOf = (q: number) => (largest * Math.abs(q)) / Math.abs(larger);
      // Where it changes sign it reaches back as well: through the element, or short of what is below it
      const back = qa * qb < 0 ? lengthOf(larger === qa ? qb : qa) * Math.abs(across) + LABEL_ROOM : 0;
      const clear = place(side, shape, lengthOf(larger) * Math.abs(across) + back + LABEL_ROOM);
      const through = back > 0 && clear === 0 && place(-side, shape, back) === 0;
      const off = (through ? 0 : clear + back) * side;
      const out = { x: normal.value.x * off, y: normal.value.y * off };
      const base = (p: Vec): Vec => ({ x: p.x + out.x, y: p.y + out.y });
      const [baseA, baseB] = [base(a), base(b)];

      for (let k = 0; k < count; k++) {
        const t = k / (count - 1);
        const at = base({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
        const q = qa + t * (qb - qa);

        const arrowLength = lengthOf(q);
        const direction = { x: axis.x * Math.sign(q), y: axis.y * Math.sign(q) };
        const arrow = forceArrow(at, direction, arrowLength, true);

        if (arrowLength >= ARROW_MIN || uniform) arrows.push(arrow);
        tails.push(arrow.from);
      }

      const area = [baseA, ...tails, baseB];
      const outline = area.map((p) => `${p.x},${p.y}`).join(' ');
      const fill = outline;
      // Past the tails, which at a zero end are on the load's own line
      const past = (q: number): Vec => {
        const sign = -Math.sign(q || larger);
        return { x: axis.x * sign, y: axis.y * sign };
      };
      // a third of the way along rather than in the middle, where a point load usually sits, or where none does
      const places = [0.3, 0.7, 0.15, 0.85].map((share) => Math.round((tails.length - 1) * share));
      const clearOf = (k: number) => {
        const x = shape.from + ((shape.to - shape.from) * k) / (tails.length - 1);
        return shapes.value.every(
          (other) => other.kind !== 'point' || (Math.abs(other.at - x) / length.value) * 2 * HALF > 24
        );
      };
      const third = places.find(clearOf) ?? places[0];
      const middleTail = tails[third];
      const texts: Text[] = uniform
        ? [
            {
              key: 'q',
              label: labelBeyond(middleTail, past(qa), 6),
              text: show(Math.abs(qa), 'intensity'),
            },
          ]
        : [
            {
              key: 'qa',
              label: loadLabel(tails[0], shape.from, past(qa), 6),
              text: show(Math.abs(qa), 'intensity'),
            },
            {
              key: 'qb',
              label: loadLabel(tails.at(-1)!, shape.to, past(qb), 6),
              text: show(Math.abs(qb), 'intensity'),
            },
          ];

      return [
        {
          key: `d${s}${i}`,
          line: null,
          arrows,
          heads: [],
          outline,
          fill,
          texts,
          area,
          axis,
          from: shape.from,
          to: shape.to,
        },
      ];
    });
  });
});

/** A force stands on the loads drawn along the element where it acts, and on the forces already there */
const pointLoads = computed(() => {
  const standing: { at: number; direction: Vec }[] = [];

  return shapes.value.flatMap((shape, s) => {
    if (shape.kind !== 'point') return [];

    const at = pointAt(shape.at);
    const tolerance = 1e-9 * length.value;
    const over = bands.value.filter((b) => b.from - tolerance <= shape.at && shape.at <= b.to + tolerance);
    const areas = over.map((b) => b.area);
    const arrows = [shape.fx, shape.fz].flatMap((value, i) => {
      if (Math.abs(value) <= 1e-9 * Math.max(Math.abs(shape.fx), Math.abs(shape.fz))) return [];

      const direction = { x: directions.value[i].x * Math.sign(value), y: directions.value[i].y * Math.sign(value) };

      const out = { x: -direction.x, y: -direction.y };
      const reach = standsOut(out, along.value) ? reachAlong(at, out, areas) : 0;
      const under = standing.filter(
        (f) =>
          Math.abs(f.at - shape.at) <= 1e-9 * length.value &&
          f.direction.x * direction.x + f.direction.y * direction.y > 0.9
      ).length;
      standing.push({ at: shape.at, direction });
      const off = (reach > 0 ? reach + 3 : 0) + under * (ARROW + LABEL_ROOM);
      const tip = { x: at.x + out.x * off, y: at.y + out.y * off };

      // Across a band's arrows it does not stand over its point: a line leads there
      const slants = reach > 0 && over.some((b) => Math.abs(out.x * b.axis.y - out.y * b.axis.x) > 0.17);

      return [
        {
          key: `p${s}${i}`,
          ...forceArrow(tip, direction, ARROW, true),
          text: show(Math.abs(value), 'force'),
          moved: reach > 0,
          lead: slants ? { x1: at.x, y1: at.y, x2: tip.x, y2: tip.y } : null,
        },
      ];
    });
    const arcs =
      Math.abs(shape.m) > 0
        ? [
            {
              key: `pm${s}`,
              center: at,
              radius: 16,
              ...momentArc(at, 16, shape.m > 0, { x: -normal.value.x, y: -normal.value.y }),
              text: show(Math.abs(shape.m), 'moment'),
            },
          ]
        : [];

    return [{ key: `p${s}`, at, arrows, arcs }];
  });
});

/**
 * A node's label as the drawing writes it: in a circle up and to the left of the node, the circle
 * a little wider for a longer label.
 */
const nodeLabels = computed(() =>
  props.element.nodes.map((node, end) => {
    const label = String(node);
    const longer = label.length - 1;

    return {
      label,
      x: ends.value[end].x - 14 - longer * 2,
      y: ends.value[end].y - 14,
      r: 1 + (LABEL_FONT / 2) * (1 + Math.pow(longer, 1.7) * 0.3),
    };
  })
);

/** The bottom fibres: a dashed line beside the element, on the side its own z points to. */
const fibres = computed(() => {
  const offset = { x: normal.value.x * 3, y: normal.value.y * 3 };
  const [a, b] = ends.value;

  return { x1: a.x + offset.x, y1: a.y + offset.y, x2: b.x + offset.x, y2: b.y + offset.y };
});

/** A released end gets the drawing's hinge: an open circle a little inside the end. */
const hingeMarks = computed(() =>
  ends.value.flatMap((point, end) => {
    if (!hinges.value[end]) return [];

    const inward = { x: -outward(end).x, y: -outward(end).y };
    return [{ end, x: point.x + inward.x * 9, y: point.y + inward.y * 9 }];
  })
);

/**
 * The sums, term by term. An arm is written in the length the moment unit is made of, so the numbers
 * multiply out to the result whatever length unit the model is read in.
 */
const sums = computed((): ShownSum[] => {
  const eq = elementEquilibrium(props.element, props.loadCase, props.system);
  const lengthOf = appStore.convertMoment(1) / appStore.convertForce(1);
  const [first] = subs.value;
  const { force: fs, moment: ms } = scales.value;

  const unknown = (key: string, letter: string, end: number, value: number, i: number, unit: 'force' | 'moment') => ({
    key,
    color: endColors.value[i],
    symbol: { letter, sub: subs.value[end] },
    value: substitutedValue(unit === 'force' ? appStore.convertForce(value) : appStore.convertMoment(value), shown),
  });
  const known = (key: string, value: number, unit: 'force' | 'moment') => ({
    key,
    color: colors.value.loads,
    value: show(Math.abs(value), unit),
  });
  const armed = (arm: number) => ({ factor: { value: shown(Math.abs(arm) * lengthOf) } });
  const signOf = (value: number): 1 | -1 => (value < 0 ? -1 : 1);

  const along = (axis: 'fx' | 'fz', i: number): ShownTerm[] => [
    ...[0, 1].map((end) => ({
      sign: 1 as const,
      ...unknown(`${axis}${end}`, i === 0 ? 'X' : 'Z', end, forces.value[end][axis], i, 'force'),
    })),
    ...eq.loads
      .filter((load) => withoutRoundOff(load[axis], fs) !== 0)
      .map((load) => ({ sign: signOf(load[axis]), ...known(load.key, load[axis], 'force') })),
  ];

  // the same expression as the sum's: a force's first component by its second arm, less the other
  const nothing = 1e-9 * Math.hypot(eq.arm.x, eq.arm.z);
  const about: ShownTerm[] = [
    ...[0, 1].flatMap((end) =>
      hinges.value[end] ? [] : [{ sign: 1 as const, ...unknown(`m${end}`, 'M', end, forces.value[end].m, 2, 'moment') }]
    ),
    ...(Math.abs(eq.arm.z) > nothing
      ? [{ sign: signOf(eq.arm.z), ...unknown('fx1', 'X', 1, forces.value[1].fx, 0, 'force'), ...armed(eq.arm.z) }]
      : []),
    ...(Math.abs(eq.arm.x) > nothing
      ? [{ sign: signOf(-eq.arm.x), ...unknown('fz1', 'Z', 1, forces.value[1].fz, 1, 'force'), ...armed(eq.arm.x) }]
      : []),
    ...eq.loads.flatMap((load): ShownTerm[] => [
      ...(withoutRoundOff(load.m, ms) !== 0
        ? [{ sign: signOf(load.m), ...known(`${load.key}m`, load.m, 'moment') }]
        : []),
      ...(withoutRoundOff(load.fx, fs) !== 0 && Math.abs(load.z) > nothing
        ? [{ sign: signOf(load.fx * load.z), ...known(`${load.key}x`, load.fx, 'force'), ...armed(load.z) }]
        : []),
      ...(withoutRoundOff(load.fz, fs) !== 0 && Math.abs(load.x) > nothing
        ? [{ sign: signOf(-load.fz * load.x), ...known(`${load.key}z`, load.fz, 'force'), ...armed(load.x) }]
        : []),
    ]),
  ];

  // a local axis points along the element as it is drawn
  const pointing = (d: Vec) => (Math.atan2(d.y, d.x) * 180) / Math.PI;
  const total = (value: number, scale: number, convert: (v: number) => number) =>
    shown(convert(withoutRoundOff(value, scale)));

  return [
    {
      symbol: 'F',
      axis: 'x',
      pointing: pointing(directions.value[0]),
      terms: along('fx', 0),
      total: total(eq.sum.fx, fs, appStore.convertForce),
      unit: appStore.units.Force,
    },
    {
      symbol: 'F',
      axis: 'z',
      pointing: pointing(directions.value[1]),
      terms: along('fz', 1),
      total: total(eq.sum.fz, fs, appStore.convertForce),
      unit: appStore.units.Force,
    },
    {
      symbol: 'M',
      axis: first,
      pointing: null,
      terms: about,
      total: total(eq.sum.m, ms, appStore.convertMoment),
      unit: appStore.units.Moment,
    },
  ];
});

const viewBox = computed(() =>
  viewBoxAround([
    ...ends.value,
    ...nodeLabels.value.flatMap((n) => [
      { x: n.x - n.r, y: n.y - n.r },
      { x: n.x + n.r, y: n.y + n.r },
    ]),
    ...endArrows.value.flatMap((a) => [a.from, a.tip, ...textCorners(a.label, a.text, FONT)]),
    ...[...endArcs.value, ...pointLoads.value.flatMap((p) => p.arcs)].flatMap((a) => [
      { x: a.center.x - a.radius, y: a.center.y - a.radius },
      { x: a.center.x + a.radius, y: a.center.y + a.radius },
      ...textCorners(a.label, a.text, FONT),
    ]),
    ...bands.value.flatMap((b) => [
      ...b.arrows.flatMap((a) => [a.from, a.tip]),
      ...(b.line ? [b.line.from, b.line.to] : []),
      ...b.texts.flatMap((t) => textCorners(t.label, t.text, FONT)),
    ]),
    ...pointLoads.value.flatMap((p) => p.arrows.flatMap((a) => [a.from, a.tip, ...textCorners(a.label, a.text, FONT)])),
  ])
);
</script>

<template>
  <div class="element-equilibrium">
    <v-btn-toggle v-model="mode" class="mode" mandatory density="compact" variant="outlined" divided color="primary">
      <v-btn value="symbols" size="small" class="text-none">{{ $t('nodes.equilibriumSymbols') }}</v-btn>
      <v-btn value="values" size="small" class="text-none">{{ $t('nodes.equilibriumValues') }}</v-btn>
    </v-btn-toggle>
    <div class="drawing-units">[{{ units.join(', ') }}]</div>
    <svg
      class="free-body"
      :viewBox="viewBox"
      preserveAspectRatio="xMidYMid meet"
      :style="{ fontSize: `${FONT}px`, maxHeight: '320px' }"
    >
      <g class="load" :style="{ color: colors.loads }">
        <g v-for="b in bands" :key="b.key">
          <polygon v-if="b.fill" :points="b.fill" class="band" />
          <polyline v-if="b.outline" :points="b.outline" fill="none" />
          <line v-if="b.line" :x1="b.line.from.x" :y1="b.line.from.y" :x2="b.line.to.x" :y2="b.line.to.y" />
          <polygon v-for="(h, i) in b.heads" :key="`h${i}`" :points="h" />
          <g v-for="(a, i) in b.arrows" :key="i">
            <line :x1="a.from.x" :y1="a.from.y" :x2="a.to.x" :y2="a.to.y" />
            <polygon :points="a.head" />
          </g>
          <text v-for="t in b.texts" :key="t.key" :x="t.label.x" :y="t.label.y" :text-anchor="t.label.anchor">
            {{ t.text }}
          </text>
        </g>
        <g v-for="p in pointLoads" :key="p.key">
          <circle v-if="p.arrows.some((a) => a.moved)" :cx="p.at.x" :cy="p.at.y" r="3" class="acts" />
          <g v-for="a in p.arrows" :key="a.key">
            <line v-if="a.lead" v-bind="a.lead" class="lead" stroke-dasharray="3 3" />
            <line :x1="a.from.x" :y1="a.from.y" :x2="a.to.x" :y2="a.to.y" />
            <polygon :points="a.head" />
            <text :x="a.label.x" :y="a.label.y" :text-anchor="a.label.anchor">{{ a.text }}</text>
          </g>
          <g v-for="a in p.arcs" :key="a.key">
            <path :d="a.path" fill="none" />
            <polygon :points="a.head" />
            <text :x="a.label.x" :y="a.label.y" :text-anchor="a.label.anchor">{{ a.text }}</text>
          </g>
        </g>
      </g>

      <!-- drawn as the canvas draws an element: the line, its bottom fibres, its nodes and hinges -->
      <line :x1="ends[0].x" :y1="ends[0].y" :x2="ends[1].x" :y2="ends[1].y" class="member" />
      <line v-bind="fibres" class="fibres" stroke-dasharray="5 4" />
      <rect v-for="(p, i) in ends" :key="`n${i}`" :x="p.x - 3" :y="p.y - 3" width="6" height="6" class="node" />
      <circle v-for="h in hingeMarks" :key="`h${h.end}`" :cx="h.x" :cy="h.y" r="6" class="hinge" />
      <g v-for="n in nodeLabels" :key="n.label" class="node-label">
        <circle :cx="n.x" :cy="n.y" :r="n.r" />
        <text :x="n.x" :y="n.y" text-anchor="middle" dy="0.35em" :font-size="LABEL_FONT">{{ n.label }}</text>
      </g>

      <g class="force">
        <g
          v-for="a in [...endArrows, ...endArcs]"
          :key="a.key"
          :style="{ color: a.color }"
          :class="{ faded: faded(a.key) }"
        >
          <path v-if="'path' in a" :d="a.path" fill="none" />
          <line v-else :x1="a.from.x" :y1="a.from.y" :x2="a.to.x" :y2="a.to.y" />
          <polygon :points="a.head" />
          <text :x="a.label.x" :y="a.label.y" :text-anchor="a.label.anchor">
            <template v-if="a.letter">
              <tspan class="symbol">{{ a.letter }}</tspan>
              <tspan :font-size="SUB_FONT" dy="3">{{ a.sub }}</tspan>
            </template>
            <template v-else>{{ a.text }}</template>
          </text>
        </g>
      </g>
    </svg>
    <EquilibriumSums v-model:hovered="hovered" :sums="sums" />
  </div>
</template>

<style scoped>
.element-equilibrium {
  position: relative;
}

/* As the node's equilibrium: small, in the drawing's top corner, so it takes no row of its own */
.mode {
  position: absolute;
  top: 0;
  right: 0;
  z-index: 1;
  height: 28px !important;
}

.mode :deep(.v-btn) {
  font-size: 0.8125rem;
  letter-spacing: normal;
  padding: 0 10px;
}

.drawing-units {
  position: absolute;
  top: 4px;
  left: 0;
  font-size: 0.8125rem;
  opacity: 0.6;
}

.free-body {
  display: block;
  width: 100%;
  margin: 32px auto 12px;
}

.symbol {
  font-style: italic;
}

.faded {
  opacity: 0.35;
}

.member {
  stroke: rgb(var(--v-theme-on-surface));
  stroke-width: 2;
  stroke-linecap: round;
}

.fibres {
  stroke: currentColor;
  stroke-width: 1;
  opacity: 0.55;
}

.node {
  fill: rgb(var(--v-theme-on-surface));
}

.hinge {
  fill: rgb(var(--v-theme-surface));
  stroke: rgb(var(--v-theme-on-surface));
  stroke-width: 2;
}

.node-label circle {
  fill: rgb(var(--v-theme-surface));
  fill-opacity: 0.8;
  stroke: rgb(var(--v-theme-on-surface));
  stroke-width: 1;
}

.node-label text {
  fill: rgb(var(--v-theme-on-surface));
}

.load line,
.load polyline,
.load path,
.force line,
.force path {
  stroke: currentColor;
  stroke-width: 2;
}

.load line.lead {
  stroke-width: 1;
  opacity: 0.7;
}

.acts {
  fill: currentColor;
}

.load polygon,
.force polygon {
  fill: currentColor;
}

.load polygon.band {
  fill: currentColor;
  opacity: 0.12;
}

.load text,
.force text {
  fill: currentColor;
  paint-order: stroke;
  stroke: rgb(var(--v-theme-surface));
  stroke-width: 4px;
}
</style>
