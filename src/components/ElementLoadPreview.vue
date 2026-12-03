<script setup lang="ts">
import { useThemeName } from '@/utils/theme';
import { computed, nextTick, ref, watch } from 'vue';
import SVGElementViewer from './SVGElementViewer.vue';
import { useAppStore } from '@/store/app';
import {
  BeamConcentratedLoad,
  BeamConcentratedDeformation,
  BeamElementLoad,
  BeamElementTrapezoidalEdgeLoad,
  BeamElementUniformEdgeLoad,
  BeamTemperatureLoad,
  LinearStaticSolver,
  Node,
} from '@edubeam/fem';
import { useViewerStore } from '@/store/viewer';
import { createDimensionRenderableNode } from '@/types/dimension';
import { drawableBeam } from '@/utils/drawableBeam';
import type { Anchor, Fit, PlotLayer, PlotLoad, PlotModel } from '@edubeam/plot';
import PlotFigure from './PlotFigure.vue';
import { alignedDimensionMarkup, plotLoadsOf, plotNodeOf, withPreviewed } from '@/utils/plotDrawing';
import { useEditorLook } from '@/utils/useEditorLook';

/** The previews drawn on the theme's canvas, as the editor is */
const themeName = useThemeName();
const props = withDefaults(
  defineProps<{
    load?: BeamElementLoad | null;
    height?: number;
    showElementLabels?: boolean;
    showNodeLabels?: boolean;
  }>(),
  {
    load: null,
    height: 200,
    showElementLabels: true,
    showNodeLabels: false,
  }
);

const viewerStore = useViewerStore();
const viewer = ref<InstanceType<typeof SVGElementViewer> | null>(null);
const solver = ref(new LinearStaticSolver());
const appStore = useAppStore();

/** The loaded element, when it can be drawn; the dialogs only preview loads on such elements. */
const beam = computed(() => (props.load ? drawableBeam(props.load.domain, props.load.target) : undefined));

const elements = computed(() => (beam.value ? [beam.value] : []));

const nodes = computed<Node[]>(() => {
  if (!beam.value || !props.load) return [];

  const domain = props.load.domain;
  return beam.value.nodes.flatMap((label) => domain.nodes.get(label) ?? []);
});

/**
 * How far below the element a dimension is drawn, in pixels so it stays clear of the element, its
 * supports and its labels however small the preview - a share of the element's length came out a
 * few pixels there, on the beam - and how far apart two of them are stacked.
 */
const DIMENSION_OFFSET_PX = 30;
const DIMENSION_STEP_PX = 24;

/**
 * What the preview measures out: where along the element the load sits.
 *
 * A concentrated load has one such distance and a trapezoidal load given a position has two, and
 * both are read from the element's first node - which is what the boxes beside the preview ask
 * for, so the drawing and the numbers being typed say the same thing. A load that covers its whole
 * element has nothing to measure: the element's own length is the answer.
 */
const dimensionLines = computed(() => {
  const load = props.load;

  if (!load) return [];

  const element = beam.value;
  if (!element) return [];

  const startNode = load.domain.nodes.get(element.nodes[0]);
  if (!startNode) return [];

  const geo = element.computeGeo();
  const elementLength = geo?.l ?? 0;
  if (!elementLength) return [];

  const cos = geo.dx / elementLength || 0;
  const sin = geo.dz / elementLength || 0;

  /** One dimension, from the first node to a point that far along the element. */
  const measured = (distance: number, label: string, line: number) => {
    const along = Math.min(Math.max(distance, 0), elementLength);
    const to = new Node(label, load.domain, [
      startNode.coords[0] + cos * along,
      startNode.coords[1],
      startNode.coords[2] + sin * along,
    ]);

    return {
      points: [
        createDimensionRenderableNode({ x: startNode.coords[0], y: startNode.coords[2] }, startNode.label),
        createDimensionRenderableNode({ x: to.coords[0], y: to.coords[2] }, to.label),
      ],
      // stacked, so two of them are read one under the other rather than on top of each other
      distance: DIMENSION_OFFSET_PX + (line - 1) * DIMENSION_STEP_PX,
      distanceUnit: 'pixel' as const,
      numberFormat: appStore.numberFormatter,
      convertLength: appStore.convertLength,
    };
  };

  if (load instanceof BeamConcentratedLoad || load instanceof BeamConcentratedDeformation) {
    return [measured(load.values[3] ?? 0, '__preview-load-distance', 1)];
  }

  if (load instanceof BeamElementTrapezoidalEdgeLoad && load.partial()) {
    const from = load.from ?? 0;
    const to = load.to ?? elementLength;

    return [measured(from, '__preview-load-from', 1), measured(to, '__preview-load-to', 2)];
  }

  return [];
});

/* ── With the plot renderer on: the member drawn by it, as the drawing will show it ──────────── */
const plotOn = computed(() => viewerStore.renderer === 'plot' && !(props.load instanceof BeamConcentratedDeformation));
const look = useEditorLook();

/** Every value of the load zero: nothing typed yet, so a grey stand-in of its kind shows instead */
const loadIsEmpty = computed(() => {
  const load = props.load;
  if (!load) return false;
  // The sizes, not a point load's place along the member (its fourth value)
  const values =
    load instanceof BeamElementTrapezoidalEdgeLoad
      ? [...load.startValues, ...load.endValues]
      : load instanceof BeamElementUniformEdgeLoad ||
          load instanceof BeamConcentratedLoad ||
          load instanceof BeamTemperatureLoad
        ? load.values.slice(0, 3)
        : [];
  return values.every((v) => !v);
});

/** A load of the kind with a size to draw: down its member's z, a ramp for a linearly varying one */
const standIn = (load: BeamElementLoad, member: string): PlotLoad[] => {
  if (load instanceof BeamElementTrapezoidalEdgeLoad) {
    return [{ kind: 'distributed', member, start: { fx: 0, fz: 0.3 }, end: { fx: 0, fz: 1 }, local: true }];
  }
  if (load instanceof BeamConcentratedLoad) {
    return [{ kind: 'pointForce', member, at: load.values[3] ?? 0, fx: 0, fz: 1, local: true }];
  }
  if (load instanceof BeamTemperatureLoad) return [{ kind: 'temperature', member, uniform: 1, gradient: 0 }];
  return [{ kind: 'distributed', member, start: { fx: 0, fz: 1 }, end: { fx: 0, fz: 1 }, local: true }];
};

const plotModel = computed((): PlotModel | null => {
  const b = beam.value;
  const [a, z] = nodes.value;
  if (!b || !props.load || !a || !z) return null;
  const id = String(b.label);
  const model: PlotModel = {
    nodes: [plotNodeOf(a), plotNodeOf(z)],
    members: [{ id, start: String(a.label), end: String(z.label), hinges: [b.hinges[0], b.hinges[1]] }],
    loads: loadIsEmpty.value ? standIn(props.load, id) : plotLoadsOf(props.load, id),
  };
  return withPreviewed(model, props.load);
});

const plotLayers = computed(
  () =>
    new Set<PlotLayer>([
      'members',
      'supports',
      'loads',
      ...(props.showNodeLabels ? (['nodeLabels'] as const) : []),
      ...(props.showElementLabels ? (['memberLabels'] as const) : []),
    ])
);

/**
 * Where the load sits, measured from the first node: a point load's place, or both ends of a load over
 * part of the member. Each is drawn off the member on the side the load is not, px.
 */
const plotDimensions = computed(() => {
  const [a, z] = nodes.value;
  const { load } = props;
  if (!load || !a || !z) return [];
  const dx = z.coords[0] - a.coords[0];
  const dz = z.coords[2] - a.coords[2];
  const length = Math.hypot(dx, dz);
  if (!(length > 0)) return [];
  const [ux, uz] = [dx / length, dz / length];

  const trapezoid = load instanceof BeamElementTrapezoidalEdgeLoad && load.partial() ? load : null;
  const point = load instanceof BeamConcentratedLoad ? load : null;
  if (!trapezoid && !point) return [];
  const values = point?.values ?? [];
  const places = trapezoid ? [trapezoid.from ?? 0, trapezoid.to ?? length] : [values[3] ?? 0];
  // The side the force comes from has its arrow; the dimension goes on the other
  const [fx = 0, fz = 0] = trapezoid
    ? [trapezoid.startValues[0] + trapezoid.endValues[0], trapezoid.startValues[1] + trapezoid.endValues[1]]
    : values;
  const [gx, gz] = (trapezoid ?? point)?.lcs ? [fx * ux - fz * uz, fx * uz + fz * ux] : [fx, fz];
  const side = -uz * gx + ux * gz >= 0 ? 1 : -1;

  return places
    .map((x) => Math.min(Math.max(x, 0), length))
    .sort((p, q) => p - q)
    .filter((at) => at > 0)
    .map((at, i) => ({
      a: { x: a.coords[0], z: a.coords[2] },
      b: { x: a.coords[0] + ux * at, z: a.coords[2] + uz * at },
      offset: (26 + 24 * i) * side,
      normal: { x: -uz * side, z: ux * side },
    }));
});

const DIMENSION_ROOM_PX = 18;
const plotExtra = computed((): Anchor[] =>
  plotDimensions.value.flatMap((d) => {
    const room = Math.abs(d.offset) + DIMENSION_ROOM_PX;
    const [dx, dy] = [d.normal.x * room, d.normal.z * room];
    return [
      { ...d.a, dx, dy },
      { ...d.b, dx, dy },
    ];
  })
);
const plotOver = (fit: Fit) =>
  plotDimensions.value.map((d) => alignedDimensionMarkup(fit, d.a, d.b, d.offset, look.value)).join('');

watch(
  () => props.load,
  async (target, previousTarget) => {
    if (!target || target === previousTarget) return;

    await nextTick();
    viewer.value?.fitContent();
  },
  { flush: 'post' }
);
</script>

<template>
  <PlotFigure
    v-if="plotOn"
    class="element-load-preview"
    :model="plotModel"
    :layers="plotLayers"
    :height="height"
    :extra="plotExtra"
    :over="plotOver"
    :ghost-loads="loadIsEmpty"
  />
  <div v-else class="element-load-preview" :style="{ height: `${height}px` }">
    <SVGElementViewer
      :id="`element-load-preview`"
      ref="viewer"
      :theme="themeName"
      class="overflow-hidden pa-1 w-100"
      :solver="solver"
      :nodes="nodes"
      :elements="elements"
      :dimlines="dimensionLines"
      :element-loads="[load]"
      :show-node-labels="showNodeLabels"
      :show-element-labels="showElementLabels"
      :show-deformed-shape="false"
      :show-reactions="false"
      :show-loads="true"
      :show-moments="false"
      :show-normal-force="false"
      :show-shear-force="false"
      :padding="24"
      :mobile-padding="24"
      :results-scale-px="32"
      fit-ignore="[data-fit-ignore='results']"
      :fit-reserve-px="0"
      :support-size="0.75"
      :number-format="appStore.numberFormatter"
      :deformation-number-format="appStore.resultFormatter"
      :convert-force="appStore.convertForce"
      :convert-force-distance="appStore.convertForceDistance"
      :convert-moment="appStore.convertMoment"
      :convert-length="appStore.convertLength"
      :convert-temperature="appStore.convertTemperature"
      :convert-displacement="appStore.convertDisplacement"
      :colors="viewerStore.colors"
    />
  </div>
</template>

<style scoped>
.element-load-preview {
  min-height: 160px;
}
</style>
