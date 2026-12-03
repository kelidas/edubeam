<script setup lang="ts">
import { computed } from 'vue';
import type { Beam2D, Node } from '@edubeam/fem';
import { useProjectStore } from '@/store/project';
import { useViewerStore } from '@/store/viewer';
import { EDITOR_SIZES } from '@/utils/plotDrawing';
import { influenceAt, influenceDirection, isLengthOrdinate } from '@/utils/influenceLine';

/** The unit force standing on the structure under the mouse, and the ordinate that is its effect. */
const props = defineProps<{ label: string | number; x: number; scale: number }>();

const projectStore = useProjectStore();
const viewerStore = useViewerStore();

const LENGTH = EDITOR_SIZES.pointArrow + 8;
const HEAD = EDITOR_SIZES.pointHead;
const HALF = EDITOR_SIZES.pointHeadWidth / 2;

const drawing = computed(() => {
  const element = projectStore.beams.find((e) => e.label === props.label) as Beam2D | undefined;
  const source = projectStore.influenceLine(props.label);
  if (!element || !source || !projectStore.loadCase.solved) return null;

  const geo = element.computeGeo();
  const x = Math.min(props.x, geo.l);
  const start = (element.domain.nodes.get(element.nodes[0]) as Node).coords;
  const unit = projectStore.influenceLineScales[isLengthOrdinate(source.quantity) ? 'length' : 'plain'];
  const reach = unit * viewerStore.resultsScalePx_ * viewerStore.resultScale.influenceLine;
  const [nx, nz] = influenceDirection(element, source.quantity, viewerStore.diagramStyle);
  const along = influenceAt(element, projectStore.loadCase, source, x) * reach;

  return {
    at: [start[0] + (geo.dx / geo.l) * x, start[2] + (geo.dz / geo.l) * x],
    // in pixels from there
    tip: [nx * along, nz * along],
  };
});
</script>

<template>
  <g
    v-if="drawing"
    class="unit-force"
    data-fit-ignore="results"
    :transform="`translate(${drawing.at[0]} ${drawing.at[1]}) scale(${1 / scale})`"
  >
    <line class="ordinate" x1="0" y1="0" :x2="drawing.tip[0]" :y2="drawing.tip[1]" stroke-width="1.5" />
    <circle :cx="drawing.tip[0]" :cy="drawing.tip[1]" r="3.5" />
    <line x1="0" :y1="-LENGTH" x2="0" :y2="-HEAD + 1" :stroke-width="EDITOR_SIZES.pointShaft" />
    <polygon :points="`0,0 ${-HALF},${-HEAD} ${HALF},${-HEAD}`" />
    <text x="0" :y="-LENGTH - 6" text-anchor="middle" :font-size="viewerStore.fontSize">F = 1</text>
  </g>
</template>

<style scoped>
.unit-force {
  pointer-events: none;
  fill: var(--eb-ink, black);
}

line {
  stroke: var(--eb-ink, black);
}

.ordinate {
  stroke-dasharray: 3 2;
}
</style>
