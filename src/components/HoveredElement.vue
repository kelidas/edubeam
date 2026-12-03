<script setup lang="ts">
import type { DiagramStyle } from '@/utils/diagramStyle';
import { computed, inject } from 'vue';
import SVGElement from './svg/Element.vue';
import SVGInfluenceDiagram from './svg/InfluenceDiagram.vue';
import { useProjectStore } from '@/store/project';
import { useViewerStore } from '@/store/viewer';
import { useAppStore } from '@/store/app';
import { intersectedKey } from '@/types/hover';

/**
 * The element under the pointer, drawn again on top of the rest so it reads clearly.
 *
 * Its own component because the hover changes as the pointer crosses the model, and the drawing
 * is one component: read there, every node, element and load would be rebuilt each time the
 * pointer moved onto or off something. Read here, only the highlight is drawn again.
 */
const props = defineProps<{
  scale: number;
  isZooming: boolean;
  /** True in the influence workspace: a straight curve, and the values read off it labelled. */
  isInfluenceViewer?: boolean;
  resultLabelMode: 'axis' | 'horizontal';
  diagramStyle?: DiagramStyle;
}>();

const projectStore = useProjectStore();
const viewerStore = useViewerStore();
const appStore = useAppStore();

const showShape = computed(() => viewerStore.drawDeformedShape || viewerStore.drawInfluenceShape);
const shapeScale = computed(
  () =>
    projectStore.defoScale *
    viewerStore.resultsScalePx_ *
    viewerStore.resultScale[props.isInfluenceViewer ? 'influenceShape' : 'deformedShape']
);

const intersected = inject(intersectedKey);

const element = computed(() => {
  const hover = intersected?.value;
  if (!hover || hover.type !== 'element' || hover.index === null) return null;

  return projectStore.beams.find((e) => e.label === hover.index) ?? null;
});

const selected = computed(() => !!element.value && projectStore.selection2.elements.includes(element.value.label));

/**
 * The highlight draws the element's diagrams again on top; their degree labels are already shown by
 * the element underneath, and working them out again on every hover asks the solver for values each
 * time. A computed, so the highlight gets the same object until the style itself changes.
 */
const highlightStyle = computed(() => (props.diagramStyle ? { ...props.diagramStyle, showDegrees: false } : undefined));
</script>

<template>
  <g v-if="element" class="hovered-copy">
    <SVGElement
      :key="`element-geometry-${element.label}`"
      class="pointer-events-none hovered"
      :class="{ selected }"
      :show-geometry="true"
      :show-results="false"
      :element="element"
      :scale="props.scale"
      :show-deformed-shape="!props.isZooming && showShape"
      :show-normal-force="!props.isZooming && viewerStore.drawNormalForce"
      :show-shear-force="!props.isZooming && viewerStore.drawShearForce"
      :show-bending-moment="!props.isZooming && viewerStore.drawBendingMoment"
      :show-label="!props.isZooming && viewerStore.showElementLabels"
      show-label-background
      :load-case="projectStore.loadCase"
      :deformed-shape-multiplier="shapeScale"
      :normal-force-multiplier="
        projectStore.normalForceScale * viewerStore.resultsScalePx_ * viewerStore.resultScale.normalForce
      "
      :shear-force-multiplier="
        projectStore.shearForceScale * viewerStore.resultsScalePx_ * viewerStore.resultScale.shearForce
      "
      :bending-moment-multiplier="
        projectStore.bendingMomentScale * viewerStore.resultsScalePx_ * viewerStore.resultScale.bendingMoment
      "
      :result-label-mode="props.resultLabelMode"
      :diagram-style="highlightStyle"
      :convert-force="appStore.convertForce"
      :convert-moment="appStore.convertMoment"
      :convert-length="appStore.convertLength"
      :smooth-deformed-shape="!props.isInfluenceViewer"
      :font-size="viewerStore.fontSize"
      :number-format="appStore.numberFormatter"
    />
    <SVGElement
      :key="`element-results-${element.label}`"
      class="pointer-events-none"
      :class="{ selected }"
      :show-geometry="false"
      :show-results="true"
      :element="element"
      :scale="props.scale"
      :show-deformed-shape="!props.isZooming && showShape"
      :show-normal-force="!props.isZooming && viewerStore.drawNormalForce"
      :show-shear-force="!props.isZooming && viewerStore.drawShearForce"
      :show-bending-moment="!props.isZooming && viewerStore.drawBendingMoment"
      :show-label="!props.isZooming && viewerStore.showElementLabels"
      show-label-background
      :load-case="projectStore.loadCase"
      :deformed-shape-multiplier="shapeScale"
      :normal-force-multiplier="
        projectStore.normalForceScale * viewerStore.resultsScalePx_ * viewerStore.resultScale.normalForce
      "
      :shear-force-multiplier="
        projectStore.shearForceScale * viewerStore.resultsScalePx_ * viewerStore.resultScale.shearForce
      "
      :bending-moment-multiplier="
        projectStore.bendingMomentScale * viewerStore.resultsScalePx_ * viewerStore.resultScale.bendingMoment
      "
      :result-label-mode="props.resultLabelMode"
      :diagram-style="highlightStyle"
      :convert-force="appStore.convertForce"
      :convert-moment="appStore.convertMoment"
      :convert-length="appStore.convertLength"
      :smooth-deformed-shape="!props.isInfluenceViewer"
      :font-size="viewerStore.fontSize"
      :number-format="appStore.numberFormatter"
    />
    <SVGInfluenceDiagram
      v-if="!props.isZooming && viewerStore.drawInfluenceLine"
      class="pointer-events-none"
      :element="element"
      :scale="props.scale"
      :result-label-mode="props.resultLabelMode"
      without-degrees
    />
  </g>
</template>
