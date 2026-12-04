<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { Beam2D } from '@edubeam/fem';
import { diagramSide } from '@edubeam/plot';
import { useProjectStore } from '../store/project';
import { useAppStore } from '../store/app';
import { useViewerStore } from '../store/viewer';
import { HATCH_SPACING_PX, hatchPositions } from '../utils/diagramStyle';
import { themedColors, useThemeName } from '../utils/theme';
import { MEASURED_AT, widthOf } from '../utils/labelWidth';
import { formatResultAsText } from '../utils/numberDisplay';
import { isLengthOrdinate } from '../utils/influenceLine';
import { extremesOf, type SectionQuantity, type SectionResult } from '../utils/sectionResults';
import {
  chainJumpsOf,
  chainOf,
  chainResultsAlong,
  chainResultsAt,
  chainStationaryPoints,
  collinearRun,
} from '../utils/sectionChain';

const projectStore = useProjectStore();
const appStore = useAppStore();
const viewerStore = useViewerStore();
const themeName = useThemeName();

const props = defineProps<{
  label: string;
}>();

/**
 * How many pieces the element is cut into. Eight gives a section every eighth of the span, which is
 * what a hand calculation would tabulate; the ends are always there on top of that.
 */
const divisions = ref(8);

/** A section the reader asks for by hand or points at in the diagram, in the length unit on show. */
const position = ref<number | null>(null);

/**
 * How far apart the sections the pointer can land on are. Held in metres so it survives a change of
 * unit, and a centimetre to begin with, which is finer than anyone reads a beam to and about one
 * pixel of the diagram at a usual span.
 *
 * Without one the step was a pixel of the diagram - so it changed with the width of the window and
 * with the length of the beam, and gave positions like 0.98252 m, which is a reading of the screen
 * rather than of the structure.
 */
const stepInMetres = ref(0.01);

const step = computed({
  get: () => appStore.convertLength(stepInMetres.value),
  set: (value: number) => {
    if (Number.isFinite(value) && value > 0) stepInMetres.value = appStore.convertInverseLength(value);
  },
});

/** Which quantity the diagram draws. The table shows them all regardless. */
const drawn = ref<Quantity['key']>('my');

/** What the open case is the influence line of, when it is of one thing: η is then read too. */
const influence = computed(() => (appStore.workspace === 'influence' ? projectStore.influenceLine(props.label) : null));
const hasEta = computed(() => influence.value !== null);
watch(hasEta, (has) => {
  if (!has && drawn.value === 'eta') drawn.value = 'w';
});

type Section = SectionResult & { eta: number };

/** The ordinate with a section: its downward movement over the size of the one imposed. */
const withEta = (section: SectionResult): Section => {
  const parts = chain.value?.parts ?? [];
  if (!influence.value || parts.length === 0) return { ...section, eta: 0 };

  const geo = parts[0].element.computeGeo();
  const turn = parts[0].reversed ? -1 : 1;
  const down = (turn * (section.u * geo.dz + section.w * geo.dx)) / geo.l;
  return { ...section, eta: down / influence.value.divisor };
};

const element = computed(() => {
  const found = projectStore.solver.domain.elements.get(props.label);

  return found instanceof Beam2D ? found : null;
});

/**
 * The straight run of elements this one belongs to - a continuous beam modelled span by span - and
 * whether to read all of it rather than this element alone. Off to begin with, so the widget opens
 * on the element it was asked about.
 */
const run = computed(() => (element.value ? collinearRun(projectStore.solver, element.value) : []));
const whole = ref(false);

/**
 * What is read: the element alone, or the whole run, laid end to end and pointing the way this
 * element does so switching between the two does not turn its numbers over.
 */
const chain = computed(() => {
  if (!element.value) return null;

  return chainOf(whole.value && run.value.length > 1 ? run.value : [element.value], element.value);
});

const usable = computed(() => {
  const parts = chain.value?.parts ?? [];

  if (parts.length === 0) return false;

  return parts.every(
    ({ element: el }) =>
      !!projectStore.solver.domain.materials.get(el.mat) && !!projectStore.solver.domain.crossSections.get(el.cs)
  );
});

/**
 * The case being read, which is the one the open tab is about: the real loads in the viewer, the
 * unit dislocations in the influence line workspace - falling back to the only case there is where
 * the app has no second workspace to speak of. The widget floats above both tabs and stays
 * open across them, so it follows whichever is on screen - and says which, since otherwise the
 * numbers would change under the reader with nothing to explain it.
 */
const loadCase = computed(() => projectStore.loadCase ?? projectStore.solver.loadCases[0]);

const solved = computed(() => usable.value && loadCase.value?.solved === true);

const length = computed(() => chain.value?.length ?? 0);

const sections = computed<Section[]>(() =>
  solved.value ? chainResultsAlong(chain.value!, loadCase.value, divisions.value).map(withEta) : []
);

/** The one section asked for, if any. It is clamped onto the element, so it is always a real one. */
const asked = computed<Section | null>(() => {
  if (!solved.value || position.value === null || !Number.isFinite(position.value)) return null;

  return withEta(chainResultsAt(chain.value!, loadCase.value, appStore.convertInverseLength(position.value)));
});

const extremes = computed<Record<Quantity['key'], number>>(() => {
  let eta = -1;
  sections.value.forEach((section, i) => {
    if (Math.abs(section.eta) > (eta < 0 ? 0 : Math.abs(sections.value[eta].eta))) eta = i;
  });

  return { ...extremesOf(sections.value), eta };
});

interface Quantity {
  key: SectionQuantity | 'eta';
  /** Written out, for the table copied to the clipboard. */
  name: string;
  /** The same name with its subscript, for the screen. */
  label: string;
  unit: string;
  convert: (value: number) => number;
}

/**
 * Each of these carries one unit, unlike a stiffness matrix, so they are shown converted and
 * labelled - a shear in kN next to a deflection in mm is what anyone reading a section wants. A
 * rotation is in radians, which is not a unit the app converts.
 *
 * They are read in the coordinate system the reader chose, which is not the one the solver works
 * in: turning the vertical axis over turns the quantities that point along it - the deflection
 * across the beam and the shear that goes with it - and leaves the two that do not, since both
 * conventions call a sagging moment and a counter-clockwise rotation positive. The letters follow
 * the same axes, so the column says which system its numbers are in.
 */
const quantities = computed<Quantity[]>(() => {
  const { v, r } = appStore.axes;
  const across = (convert: (value: number) => number) => (value: number) => appStore.vertical(convert(value));

  return [
    { key: 'n', name: 'N', label: 'N', unit: appStore.units.Force, convert: appStore.convertForce },
    {
      key: 'vz',
      name: `V${v}`,
      label: `V<sub>${v}</sub>`,
      unit: appStore.units.Force,
      convert: across(appStore.convertForce),
    },
    {
      key: 'my',
      name: `M${r}`,
      label: `M<sub>${r}</sub>`,
      unit: appStore.units.Moment,
      convert: appStore.convertMoment,
    },
    { key: 'u', name: 'ux', label: 'u<sub>x</sub>', unit: appStore.units.Length, convert: appStore.convertLength },
    {
      key: 'w',
      name: `u${v}`,
      label: `u<sub>${v}</sub>`,
      unit: appStore.units.Length,
      convert: across(appStore.convertLength),
    },
    { key: 'phi', name: 'φ', label: 'φ', unit: 'rad', convert: (value: number) => value },
    ...(influence.value
      ? [
          isLengthOrdinate(influence.value.quantity)
            ? {
                key: 'eta' as const,
                name: 'η',
                label: 'η',
                unit: appStore.units.Length,
                convert: appStore.convertLength,
              }
            : { key: 'eta' as const, name: 'η', label: 'η', unit: '–', convert: (value: number) => value },
        ]
      : []),
  ];
});

/** Each quantity in the colour the drawing has it in; an ordinate of an influence line in that of its quantity. */
const colors = computed<Record<Quantity['key'], string>>(() => {
  const themed = themedColors(viewerStore.colors, themeName.value);
  const forces = { N: themed.normalForce, V: themed.shearForce, M: themed.bendingMoment };
  const of = influence.value?.quantity;

  return {
    n: forces.N,
    vz: forces.V,
    my: forces.M,
    u: themed.deformedShape,
    w: themed.deformedShape,
    phi: themed.deformedShape,
    eta: of === 'N' || of === 'V' || of === 'M' ? forces[of] : themed.reactions,
  };
});

const quantityOf = (key: Quantity['key']) => quantities.value.find((q) => q.key === key)!;

/**
 * The nodes along what is read, named - the two ends of an element, and every joint of a run.
 *
 * The element is drawn straight here whatever its angle, so which end is which is not something the
 * picture can say on its own - and x is measured from the first of them, which is the one fact the
 * whole table rests on.
 */
const ends = computed(() => chain.value?.nodes ?? []);

/**
 * Numerical noise written as zero.
 *
 * A quantity that is zero at a section comes back from the solve as something like 9·10⁻¹⁶ - the
 * residue of adding and subtracting numbers of the order of the peak. At five significant figures
 * that reads as a value, and a diagram label of "9.09·10⁻¹⁶" at a free end is worse than useless.
 * The test is relative to the largest value of the same quantity, so a genuinely small result -
 * an axial shortening of a micrometre next to a millimetre of deflection - is left alone.
 */
const clean = (value: number, key?: Quantity['key']) => {
  if (key && Math.abs(value) < 1e-9 * (peaks.value[key] || 0)) return 0;

  return Object.is(value, -0) ? 0 : value;
};

const show = (value: number, key?: Quantity['key']) => appStore.formatResultText(clean(value, key));

/**
 * Positions along the element, which are read differently from the results beside them: a section
 * at a third of a six metre beam is 2 m, not 2·10⁰, whatever exponent style the results are set to.
 * The plain range is wide enough that a distance almost always falls inside it.
 */
const showLength = (value: number) => formatResultAsText(value, 'auto', appStore.resultFormatter);

/** Three figures rather than five, for the labels in the diagram, where space is the constraint. */
const diagramFormatter = computed(
  () =>
    new Intl.NumberFormat(appStore.resultFormatter.resolvedOptions().locale, {
      maximumSignificantDigits: 3,
    })
);

const showBriefly = (value: number, key?: Quantity['key']) =>
  formatResultAsText(clean(value, key), appStore.numberStyle, diagramFormatter.value);

/** The largest of each quantity across the sections shown, which is what the bars are drawn to. */
const largest = computed<Record<Quantity['key'], number>>(() => {
  const found = {} as Record<Quantity['key'], number>;

  for (const { key } of quantities.value) {
    found[key] = sections.value.reduce((max: number, section: Section) => Math.max(max, Math.abs(section[key])), 0);
  }

  return found;
});

/**
 * The same, over the finely sampled curve rather than the table: what counts as noise should not
 * change when the division count does.
 */
const peaks = computed<Record<Quantity['key'], number>>(() => {
  const found = {} as Record<Quantity['key'], number>;

  for (const { key } of quantities.value) {
    found[key] = curve.value.reduce((max: number, section: Section) => Math.max(max, Math.abs(section[key])), 0);
  }

  return found;
});

/**
 * A bar beside the number, from the middle of the cell: right for positive, left for negative.
 *
 * The shape of a diagram is the thing a table hides - a column of numbers does not show where the
 * moment peaks or where the shear changes sign the way a drawing does. It is drawn as a strip under
 * the number rather than as the cell's background, because the app paints table rows with an
 * `!important` background of its own, which would take any background image with it.
 */
const bar = (section: Section, key: Quantity['key']) => {
  const max = largest.value[key];
  const ratio = max ? section[key] / max : 0;
  const half = 50 * Math.abs(ratio);

  return { left: ratio < 0 ? `${50 - half}%` : '50%', width: `${half}%` };
};

// ---------------------------------------------------------------------------
// The diagram
// ---------------------------------------------------------------------------

/**
 * The element drawn straight, whatever its angle, with one quantity plotted across it.
 *
 * A table gives exact numbers but not the shape, and the shape is half of what a section result
 * means: where the moment peaks, where the shear changes sign, which way the beam bends. Each is
 * drawn to the side the main drawing plots it on, so the two agree: a positive moment, deflection
 * or rotation downwards, a positive normal or shear force upwards.
 *
 * Pointing at it sets the section - which is the "walk along the beam and watch the numbers" idea,
 * costing nothing extra here because the widget is already showing one section at a time.
 */
const plot = ref<SVGSVGElement | null>(null);
const plotWidth = ref(320);

/**
 * How large the numbers on the diagram are written, and everything that follows from it.
 *
 * The rest of the drawing is laid out in proportion to this rather than in fixed pixels, so the
 * size is the only thing to change: how far a label sits from its point, how far apart two of them
 * have to be before they are on the same line, and how wide a number will be written.
 */
const LABEL_SIZE = 12;
const em = LABEL_SIZE / MEASURED_AT;

/**
 * The ring a node's name sits in, sized the way the drawing sizes its own.
 *
 * Half the font plus a little is what makes a ring look drawn around a character rather than a
 * character dropped into a hoop, and growing it with the length of the name keeps a node called
 * "left" inside its ring rather than spilling out of it.
 */
const ringAround = (node: string) => 1 + (LABEL_SIZE / 2) * (1 + Math.pow(String(node).length - 1, 1.7) * 0.3);

const PAD_X = 10;
/** How far the curve reaches either side of the axis at its peak. */
const REACH = Math.round(46 * em);
/** The space between the end of an ordinate and the number written beyond it. */
const GAP = 4 * em;

let observer: ResizeObserver | null = null;

/*
 * The drawing is taken out of the page and put back whenever the element briefly goes missing - and
 * a change made from the bottom bar rebuilds the whole model, so it does. The observer has to follow
 * whichever drawing is there now: left on the old one, it heard that drawing report no width as it
 * was removed, and the new one was never measured, so the diagram stayed at its narrowest.
 */
watch(
  plot,
  (element, previous) => {
    if (previous) observer?.unobserve(previous);
    if (!element || typeof ResizeObserver === 'undefined') return;

    observer ??= new ResizeObserver(([entry]) => {
      // a drawing out of the page has no width, which is not a width to draw at
      if (entry.contentRect.width > 0) plotWidth.value = Math.max(120, entry.contentRect.width);
    });
    observer.observe(element);
  },
  { flush: 'post' }
);

onBeforeUnmount(() => observer?.disconnect());

/**
 * Room above the axis and below it: the curve and, beyond it, the longest number written along an
 * ordinate on that side - written upright, a number takes height rather than width. A side nothing
 * is drawn on keeps only what the node names and the reading at the top need.
 */
const rooms = computed(() => {
  const longest = (sign: 1 | -1) =>
    Math.max(
      -1,
      ...sections.value
        .filter((s) => Math.sign(clean(s[drawn.value], drawn.value) * downward.value) === sign)
        .map((s) => widthOf(showBriefly(quantityOf(drawn.value).convert(s[drawn.value]), drawn.value), LABEL_SIZE))
    );
  const side = (sign: 1 | -1) => {
    const text = longest(sign);
    return text < 0 ? 34 * em : Math.max(34 * em, REACH + GAP + 3 * em + text + 4 * em);
  };

  return { above: Math.round(side(-1)), below: Math.round(side(1)) };
});

const plotHeight = computed(() => rooms.value.above + rooms.value.below);

/** Where the axis sits and how far the diagram may reach either side of it. */
const axis = computed(() => ({
  y: rooms.value.above,
  reach: REACH,
  left: PAD_X,
  right: Math.max(PAD_X + 20, plotWidth.value - PAD_X),
}));

const atX = (x: number) =>
  axis.value.left + (axis.value.right - axis.value.left) * (length.value ? x / length.value : 0);

/**
 * The curve, sampled far more finely than the table is: the table is a set of readings, the diagram
 * is the shape between them, and tying the two together would make a parabola look like a chain of
 * chords whenever few sections were asked for.
 */
const curve = computed(() =>
  solved.value
    ? chainResultsAlong(chain.value!, loadCase.value, 100 * (chain.value?.parts.length ?? 1)).map(withEta)
    : []
);

/** 1 where a positive value is drawn below the axis, -1 where above it: on the side the drawing has it. */
const downward = computed(() => {
  const style = viewerStore.diagramStyle;
  const side = (of: 'N' | 'V' | 'M') => diagramSide(of, style.momentOnTensionSide, style);

  switch (drawn.value) {
    case 'n':
      return side('N');
    case 'vz':
      return side('V');
    case 'my':
      return side('M');
    case 'eta': {
      const of = influence.value?.quantity;
      if (of === 'RM') return side('M');
      return of === 'N' || of === 'V' || of === 'M' ? side(of) : -1;
    }
    default:
      return 1;
  }
});

const scale = computed(() => {
  const peak = curve.value.reduce((max, section) => Math.max(max, Math.abs(section[drawn.value])), 0);

  return peak ? axis.value.reach / peak : 0;
});

const atY = (value: number) => axis.value.y + value * downward.value * scale.value;

const outline = computed(() => curve.value.map((s) => `${atX(s.x)},${atY(s[drawn.value])}`).join(' '));

const filled = computed(() => {
  if (!curve.value.length) return '';

  return `${atX(0)},${axis.value.y} ${outline.value} ${atX(length.value)},${axis.value.y}`;
});

/** Lines across the diagram, as the drawing hatches it, where that is the style chosen. */
const hatch = computed(() => {
  // a deflection is a shape rather than a diagram, and the drawing leaves it unfilled
  if (viewerStore.diagramStyle.fill !== 'hatch' || !filledIn.value || !length.value) return '';

  const perPixel = length.value / (axis.value.right - axis.value.left);
  const samples = curve.value.map((s) => [s.x, s[drawn.value]] as const);
  const minimum = scale.value ? 1 / scale.value : Infinity;

  return hatchPositions(samples, length.value, HATCH_SPACING_PX * perPixel, minimum)
    .map(([x, value]) => `M${atX(x)} ${axis.value.y}V${atY(value)}`)
    .join('');
});

/** The internal forces and the influence lines are filled, as the drawing fills them. */
const filledIn = computed(() => !['u', 'w', 'phi'].includes(drawn.value));
const tint = computed(() => (filledIn.value && viewerStore.diagramStyle.fill === 'solid' ? 0.12 : 0));

/** The sections the table lists, marked on the diagram - as if each were a node of its own. */
const marks = computed(() =>
  sections.value.map((section) => ({
    x: atX(section.x),
    at: section.x,
    y: atY(section[drawn.value]),
    value: section[drawn.value],
    side: section.side,
    text: showBriefly(quantityOf(drawn.value).convert(section[drawn.value]), drawn.value),
  }))
);

/**
 * Where the drawn quantity turns, solved against its own slope rather than read off the table.
 *
 * The peak of a moment almost never falls on a regular division, and it is usually the one place on
 * the beam anyone wants a number from. Marking it is only half of it - the pointer stops there too,
 * so the exact value can be read in the row above.
 */
const turns = computed(() => {
  if (!solved.value) return [];
  if (drawn.value !== 'eta') return chainStationaryPoints(chain.value!, loadCase.value, drawn.value);

  // on a level beam the ordinate is the deflection over a number, and turns where that does
  const geo = chain.value!.parts[0].element.computeGeo();
  return Math.abs(geo.dz) < 1e-9 * geo.l ? chainStationaryPoints(chain.value!, loadCase.value, 'w') : [];
});

const turningMarks = computed(() =>
  turns.value.map((x) => {
    const section = withEta(chainResultsAt(chain.value!, loadCase.value, x));

    return {
      x: atX(x),
      y: atY(section[drawn.value]),
      value: section[drawn.value],
      text: showBriefly(quantityOf(drawn.value).convert(section[drawn.value]), drawn.value),
    };
  })
);

/**
 * Where the quantity on show steps, which is not everywhere a section is read either side.
 *
 * A prescribed deformation steps the deflection and leaves the internal forces whole, so on a
 * moment diagram its distance is an ordinary place on the beam - and writing two numbers there,
 * ahead of everything else and at the cost of a neighbour, says a jump is there when none is.
 */
const stepsHere = (at: number) => {
  if (!solved.value) return false;

  if (drawn.value === 'eta') {
    const pair = sections.value.filter((s) => s.side && Math.abs(s.x - at) < 1e-6).map((s) => s.eta);
    return pair.length === 2 && Math.abs(pair[0] - pair[1]) > 1e-5 * (peaks.value.eta || 1);
  }

  return chainJumpsOf(chain.value!, loadCase.value, drawn.value).some((jump) => Math.abs(jump - at) < 1e-6);
};

/**
 * Everything written on the diagram, in the order it earns its place.
 *
 * A value at a jump is the point of a jump - the shear before a load and after it are two different
 * readings and both are wanted - so those are written before anything else, then a peak, and only
 * the regular sections give way. The two of a pair are set apart left and right of the ordinate and one
 * above the curve, one below, so neither has to be dropped for the other.
 *
 * What is dropped is whatever would be written on top of something already there. Nine numbers
 * across a diagram sit about sixty pixels apart and are forty wide, so they only collide near a
 * jump or a peak - which is exactly where the numbers that matter are.
 */
/**
 * A number written upright beside an ordinate, reading upwards: anchored at `y`, it runs down from
 * there (`end`) for a value drawn below the axis and up (`start`) for one drawn above it, so it
 * always reads away from the curve. Upright, the numbers of neighbouring sections stand side by
 * side a line apart rather than needing their whole length between them.
 */
interface DiagramLabel {
  x: number;
  y: number;
  anchor: 'start' | 'end';
  text: string;
  kind: 'turn' | 'jump' | 'ordinate';
}

/** The box a label takes: a line of text across, its length along the ordinate. */
const box = (label: DiagramLabel) => {
  const length = widthOf(label.text, LABEL_SIZE);
  const half = LABEL_SIZE / 2;

  return {
    across: [label.x - half, label.x + half] as const,
    along: (label.anchor === 'end' ? [label.y, label.y + length] : [label.y - length, label.y]) as readonly [
      number,
      number,
    ],
  };
};

/**
 * The same label, nudged back inside the drawing: the section at either end sits against the edge,
 * and half a line of text there hangs off the side.
 */
const fitted = (label: DiagramLabel): DiagramLabel => {
  const [from, to] = box(label).across;
  const over = Math.max(0, to - (plotWidth.value - 1)) - Math.max(0, 1 - from);

  return over === 0 ? label : { ...label, x: label.x - over };
};

const clashes = (a: DiagramLabel, b: DiagramLabel) => {
  const one = box(a);
  const other = box(b);
  const overlap = (p: readonly [number, number], q: readonly [number, number], gap: number) =>
    p[0] < q[1] + gap && q[0] < p[1] + gap;

  return overlap(one.across, other.across, em) && overlap(one.along, other.along, 2 * em);
};

/** Away from the axis, the way a value is drawn: 1 for one drawn below it, or a zero, -1 for one above. */
const outward = (value: number) => (clean(value, drawn.value) * downward.value >= 0 ? 1 : -1);
const anchorFor = (value: number) => (outward(value) === 1 ? 'end' : 'start');

const labels = computed<DiagramLabel[]>(() => {
  const wanted: DiagramLabel[] = [];

  for (const mark of marks.value) {
    if (mark.side && stepsHere(mark.at)) {
      // the two of a pair stand either side of the ordinate, a line of text apart
      wanted.push({
        x: mark.x + mark.side * (LABEL_SIZE / 2 + em),
        y: mark.y + outward(mark.value) * GAP,
        anchor: anchorFor(mark.value),
        text: mark.text,
        kind: 'jump',
      });
    }
  }

  for (const mark of turningMarks.value) {
    // past the ring that marks it
    wanted.push({
      x: mark.x,
      y: mark.y + outward(mark.value) * (GAP + 3 * em),
      anchor: anchorFor(mark.value),
      text: mark.text,
      kind: 'turn',
    });
  }

  // every section asks for its number; where they are too close, every other one or so is kept
  for (const mark of marks.value) {
    // a pair that does step here is already written, as two numbers rather than one
    if (mark.side === -1 && stepsHere(mark.at)) continue;
    // and where it does not step, the two carry the same number: one of them says it
    if (mark.side === 1) continue;

    wanted.push({
      x: mark.x,
      y: mark.y + outward(mark.value) * GAP,
      anchor: anchorFor(mark.value),
      text: mark.text,
      kind: 'ordinate',
    });
  }

  const kept: DiagramLabel[] = [];

  for (const label of wanted) {
    const placed = fitted(label);

    if (kept.some((already) => clashes(already, placed))) continue;

    kept.push(placed);
  }

  return kept;
});

/**
 * How near the pointer has to come to a section for it to be taken as meant.
 *
 * Half a step is right for a grid the reader can aim at, but the peak of a moment is not on any
 * grid: at a centimetre step that would be about one pixel wide, so the one place on the beam worth
 * stopping at would be the hardest to hit. Magnetism is a matter of pointing, so its reach is set
 * in pointing terms - a few pixels of the diagram - and the step only governs the space between.
 */
const reach = computed(() => {
  const perPixel = length.value ? length.value / (axis.value.right - axis.value.left) : 0;

  return Math.max(stepInMetres.value / 2, perPixel * 4);
});

/**
 * The nearest section the pointer is allowed to stop on.
 *
 * A step alone cannot always reach what a reader is after - an eighth of a three metre beam is
 * 37.5 cm, which no whole centimetre lands on, and a moment peaks wherever the shear happens to
 * cross zero. Those, with the two ends, are exactly the places someone points at, so they pull the
 * pointer onto them; everywhere else it is the step.
 *
 * Only the pointer is held to this. A distance typed into the field is taken as it is written.
 */
const snap = (metres: number) => {
  const at = Math.min(Math.max(metres, 0), length.value);
  const size = stepInMetres.value;

  if (!(size > 0)) return at;

  // the sections the table lists, the two ends, and wherever the drawn quantity turns
  const nearest = [...sections.value.map((section) => section.x), ...turns.value].reduce(
    (best, candidate) => (Math.abs(candidate - at) < Math.abs(best - at) ? candidate : best),
    Infinity
  );

  if (Math.abs(nearest - at) <= reach.value) return nearest;

  // a step of 0.01 gives 0.37000000000000005 at the thirty-seventh of them
  return Number(Math.min(Math.max(Math.round(at / size) * size, 0), length.value).toPrecision(12));
};

const track = (event: PointerEvent) => {
  const box = plot.value?.getBoundingClientRect();

  if (!box || !solved.value) return;

  const along = ((event.clientX - box.left - axis.value.left) / (axis.value.right - axis.value.left)) * length.value;

  position.value = Number(appStore.convertLength(snap(along)).toPrecision(12));
};

/** The reading where the pointer is: the value, in a tag beside its point as the drawing's readout has it. */
const reading = computed(() => {
  if (!asked.value) return null;

  const quantity = quantityOf(drawn.value);
  const text = `${showBriefly(quantity.convert(asked.value[drawn.value]), drawn.value)} ${quantity.unit}`;
  const x = atX(asked.value.x);
  const width = widthOf(text, LABEL_SIZE) + 12;
  const left = Math.min(Math.max(x - width / 2, 1), plotWidth.value - width - 1);

  return { x, y: atY(asked.value[drawn.value]), text, left, width };
});

/** Everything on show, tab separated, so it can go straight into a spreadsheet. */
const copy = () => {
  const header = ['x', ...quantities.value.map((q) => q.name)].join('\t');
  const line = (section: SectionResult) =>
    [appStore.convertLength(section.x), ...quantities.value.map((q) => q.convert(section[q.key]))].join('\t');

  navigator.clipboard?.writeText([header, ...sections.value.map(line)].join('\n'));
};
</script>

<template>
  <div class="fill-height d-flex flex-column">
    <template v-if="usable">
      <div class="d-flex align-center ga-3 pa-2 flex-grow-0 border-b">
        <v-text-field
          v-model.number="divisions"
          type="number"
          min="1"
          max="200"
          density="compact"
          variant="outlined"
          hide-details
          style="max-width: 110px"
          :label="$t('common.divisions')"
        />
        <!--
          A section asked for is the other half of the question: not "what does it do along its
          length" but "what does it carry here". It is solved at that distance rather than read off
          the table, so it does not depend on the division count landing on it.
        -->
        <v-text-field
          v-model.number="position"
          type="number"
          :min="0"
          :max="appStore.convertLength(length)"
          :step="step"
          density="compact"
          variant="outlined"
          hide-details
          clearable
          style="max-width: 150px"
          :label="`${$t('common.atPosition')} [${appStore.units.Length}]`"
        />
        <v-text-field
          v-model.number="step"
          type="number"
          :min="0"
          density="compact"
          variant="outlined"
          hide-details
          style="max-width: 110px"
          :label="$t('common.step')"
        />
        <span class="text-caption text-medium-emphasis"
          >L = {{ showLength(appStore.convertLength(length)) }} {{ appStore.units.Length }}</span
        >
        <!-- offered only where there is a run to read: the element carries on in line at a joint -->
        <v-checkbox-btn
          v-if="run.length > 1"
          v-model="whole"
          density="compact"
          hide-details
          class="flex-grow-0"
          :label="`${$t('common.wholeBeam')} (${run.length})`"
        />
        <v-chip v-if="appStore.workspace === 'influence'" size="x-small" color="primary" label>
          {{ $t('analysis.influence') }}
        </v-chip>
        <v-btn
          icon="mdi-content-copy"
          size="small"
          density="comfortable"
          variant="text"
          class="ml-auto"
          :title="$t('common.copy')"
          @click="copy"
        />
      </div>

      <div class="flex-grow-1 pa-2" style="overflow: auto">
        <div v-if="!solved" class="text-caption text-medium-emphasis">{{ $t('common.notSolved') }}</div>

        <template v-else>
          <div class="d-flex align-center ga-2 mb-1">
            <v-btn-toggle v-model="drawn" density="compact" variant="outlined" divided mandatory>
              <v-btn
                v-for="q in quantities"
                :key="q.key"
                :value="q.key"
                :data-quantity="q.key"
                size="x-small"
                class="text-none px-3"
              >
                <span :style="{ color: colors[q.key] }" v-html="q.label"></span>
              </v-btn>
            </v-btn-toggle>
            <span class="text-caption text-medium-emphasis">[{{ quantityOf(drawn).unit }}]</span>
            <span class="text-caption text-medium-emphasis ml-auto">{{ $t('common.pointAlongHint') }}</span>
          </div>

          <svg
            ref="plot"
            :viewBox="`0 0 ${plotWidth} ${plotHeight}`"
            :height="plotHeight"
            class="diagram d-block mb-2"
            :style="{ '--quantity': colors[drawn] }"
            @pointermove="track"
            @pointerdown="track"
          >
            <polygon :points="filled" fill="var(--quantity)" :fill-opacity="tint" />
            <path v-if="hatch" :d="hatch" class="hatch" />
            <polyline :points="outline" fill="none" stroke="var(--quantity)" stroke-width="1.5" />

            <!-- an ordinate at every section the table lists, as if each were a node of its own -->
            <g v-for="(mark, i) in marks" :key="i">
              <line :x1="mark.x" :y1="axis.y" :x2="mark.x" :y2="mark.y" stroke="var(--quantity)" stroke-width="0.75" />
              <circle class="ordinate" :cx="mark.x" :cy="mark.y" :r="1.8 * em" fill="var(--quantity)" />
            </g>

            <!-- every number the diagram has room for, the ones at a jump and a peak first -->
            <text
              v-for="(written, i) in labels"
              :key="`label-${i}`"
              :class="written.kind"
              :x="written.x"
              :y="written.y"
              :text-anchor="written.anchor"
              :transform="`rotate(-90 ${written.x} ${written.y})`"
              dy="0.35em"
              :font-size="LABEL_SIZE"
              :font-weight="written.kind === 'turn' ? 600 : 400"
              fill="var(--quantity)"
            >
              {{ written.text }}
            </text>

            <!-- where the quantity turns: solved for, so it need not be one of the sections above -->
            <g v-for="(mark, i) in turningMarks" :key="`turn-${i}`">
              <line
                :x1="mark.x"
                :y1="axis.y"
                :x2="mark.x"
                :y2="mark.y"
                stroke="var(--quantity)"
                stroke-width="1"
                stroke-dasharray="2 2"
              />
              <circle
                class="turn"
                :cx="mark.x"
                :cy="mark.y"
                :r="3 * em"
                fill="rgb(var(--v-theme-surface))"
                stroke="var(--quantity)"
                stroke-width="1.5"
              />
            </g>

            <!-- the element itself, drawn straight whatever its angle, with a named node at each end
                 and at every joint of a run -->
            <line :x1="atX(0)" :y1="axis.y" :x2="atX(length)" :y2="axis.y" stroke="currentColor" stroke-width="2" />
            <!-- its bottom fibres, which say what side of it is below -->
            <line
              class="fibres"
              :x1="atX(0)"
              :y1="axis.y + 4"
              :x2="atX(length)"
              :y2="axis.y + 4"
              stroke-dasharray="5 4"
            />
            <g v-for="node in ends" :key="node.label">
              <rect
                :x="atX(node.x) - 3 * em"
                :y="axis.y - 3 * em"
                :width="6 * em"
                :height="6 * em"
                fill="currentColor"
              />
              <circle class="node" :cx="atX(node.x)" :cy="axis.y - 14 * em" :r="ringAround(node.label)" />
              <text
                class="node"
                :x="atX(node.x)"
                :y="axis.y - 14 * em"
                text-anchor="middle"
                dy="0.35em"
                :font-size="LABEL_SIZE"
                fill="currentColor"
              >
                {{ node.label }}
              </text>
            </g>

            <g v-if="reading" class="reading">
              <line :x1="reading.x" y1="4" :x2="reading.x" :y2="plotHeight - 4" class="cursor" />
              <line
                :x1="reading.x"
                :y1="axis.y"
                :x2="reading.x"
                :y2="reading.y"
                stroke="var(--quantity)"
                stroke-width="2"
              />
              <circle :cx="reading.x" :cy="axis.y" r="3" fill="currentColor" />
              <circle class="tip" :cx="reading.x" :cy="reading.y" r="4" fill="var(--quantity)" />
              <rect :x="reading.left" y="1" :width="reading.width" height="20" rx="5" class="tag" />
              <text
                :x="reading.left + reading.width / 2"
                y="11"
                dy="0.35em"
                text-anchor="middle"
                :font-size="LABEL_SIZE"
                font-weight="600"
                fill="var(--quantity)"
              >
                {{ reading.text }}
              </text>
            </g>
          </svg>
        </template>

        <v-table v-if="solved" class="border text-right" density="compact" style="white-space: nowrap">
          <thead>
            <tr>
              <th class="text-right px-2 font-weight-regular">
                x<span class="text-medium-emphasis"> [{{ appStore.units.Length }}]</span>
              </th>
              <th v-for="q in quantities" :key="q.key" class="text-right px-2 font-weight-regular">
                <span :style="{ color: colors[q.key] }" v-html="q.label"></span
                ><span class="text-medium-emphasis"> [{{ q.unit }}]</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <!-- The section asked for sits above the regular ones, marked, in the same columns. -->
            <tr v-if="asked" class="asked">
              <th class="text-right px-2 font-weight-regular">
                <v-icon size="12" icon="mdi-arrow-right-thin" class="mr-1" />{{
                  showLength(appStore.convertLength(asked.x))
                }}
              </th>
              <td v-for="q in quantities" :key="q.key" class="px-2">{{ show(q.convert(asked[q.key]), q.key) }}</td>
            </tr>
            <tr v-for="(section, i) in sections" :key="i">
              <th class="text-right px-2 text-medium-emphasis font-weight-regular">
                {{ showLength(appStore.convertLength(section.x))
                }}<sup v-if="section.side">{{ section.side === -1 ? '−' : '+' }}</sup>
              </th>
              <td
                v-for="q in quantities"
                :key="q.key"
                class="px-2 value"
                :class="{ 'font-weight-bold': extremes[q.key] === i }"
              >
                {{ show(q.convert(section[q.key]), q.key) }}
                <span class="bar" :style="{ ...bar(section, q.key), background: colors[q.key] }" />
              </td>
            </tr>
          </tbody>
        </v-table>

        <div v-if="solved" class="text-caption text-medium-emphasis mt-2">{{ $t('common.extremeShownHint') }}</div>
      </div>
    </template>

    <div v-else class="pa-3">Element does not specify material or cross section.</div>
  </div>
</template>

<style scoped>
/* The table is a child component's, so every rule for it has to reach past the scope. */
:deep(table td + td),
:deep(table th + td),
:deep(thead th + th) {
  border-left: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}

/*
 * Columns of a fixed width, so they do not resize as the numbers in them change.
 *
 * A table sized to its content re-measures every time a value does: pointing along the beam rewrites
 * the pinned row several times a second, and each rewrite nudged every column. The numbers are all
 * of one kind and one width is enough for them, so the width is settled once and the table scrolls
 * inside the widget when the widget is too narrow for it.
 */
:deep(table) {
  table-layout: fixed;
  width: max-content;
  min-width: 100%;
}

:deep(thead th) {
  width: 106px;
  min-width: 106px;
}

:deep(thead th:first-child) {
  width: 78px;
  min-width: 78px;
}

.diagram {
  width: 100%;
  touch-action: none;
  cursor: crosshair;
}

/* The numbers keep clear of the lines they stand on, as on the drawing */
.diagram text {
  paint-order: stroke;
  stroke: rgb(var(--v-theme-surface));
  stroke-width: 3px;
  stroke-linejoin: round;
}

.diagram .hatch {
  stroke: var(--quantity);
  stroke-width: 1;
  opacity: 0.5;
}

.diagram .fibres {
  stroke: currentColor;
  stroke-width: 1;
  opacity: 0.55;
}

.diagram circle.node {
  fill: rgb(var(--v-theme-surface));
  fill-opacity: 0.8;
  stroke: currentColor;
}

.diagram .cursor {
  stroke: currentColor;
  stroke-width: 1;
  stroke-dasharray: 3 3;
  opacity: 0.4;
}

.diagram .tip {
  stroke: rgb(var(--v-theme-surface));
  stroke-width: 1.5;
}

.diagram .tag {
  fill: rgb(var(--v-theme-surface));
  stroke: var(--quantity);
  stroke-opacity: 0.6;
}

.diagram .reading text {
  stroke: none;
}

/* Room under the number for the bar, which is laid over the row's own background rather than in it. */
.value {
  position: relative;
  padding-bottom: 5px !important;
}

.bar {
  position: absolute;
  bottom: 2px;
  height: 2px;
  opacity: 0.55;
}

.asked td,
.asked th {
  background: rgba(var(--v-theme-primary), 0.14) !important;
}
</style>
