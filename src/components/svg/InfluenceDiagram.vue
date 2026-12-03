<script setup lang="ts">
import { computed } from 'vue';
import type { Beam2D, Node } from '@edubeam/fem';
import { useAppStore } from '@/store/app';
import { useProjectStore } from '@/store/project';
import { useViewerStore } from '@/store/viewer';
import { HATCH_SPACING_PX, hatchPositions, polynomialDegree } from '@/utils/diagramStyle';
import {
  labelAnchorOffset,
  resultLabelOffset,
  resultLabelOrientation,
  type ResultLabelMode,
} from '@/utils/diagramLabels';
import { elementBreaks } from '@/utils/elementSampling';
import {
  influenceAt,
  influenceClass,
  influenceDirection,
  influencePositions,
  isLengthOrdinate,
  labelPositions,
} from '@/utils/influenceLine';

/**
 * The influence line along one element, drawn as an internal force diagram is: the same outline,
 * hatch, degrees and labels, in the colour of the quantity it is the influence line of.
 */
const props = defineProps<{
  element: Beam2D;
  scale: number;
  resultLabelMode: ResultLabelMode;
  /** For the hover's copy: the element underneath already shows them. */
  withoutDegrees?: boolean;
  /** The largest ordinate, px, where that is not the viewer's own (a picture to export). */
  sizePx?: number;
}>();

const appStore = useAppStore();
const projectStore = useProjectStore();
const viewerStore = useViewerStore();

const source = computed(() => (projectStore.loadCase.solved ? projectStore.influenceLine(props.element.label) : null));

const drawing = computed(() => {
  const of = source.value;
  const { element, scale } = props;
  const loadCase = projectStore.loadCase;
  if (!of) return null;

  const unit = projectStore.influenceLineScales[isLengthOrdinate(of.quantity) ? 'length' : 'plain'];
  const reach = unit * (props.sizePx ?? viewerStore.resultsScalePx_) * viewerStore.resultScale.influenceLine;
  if (!(reach > 0)) return null;

  const style = viewerStore.diagramStyle;
  const fontSize = viewerStore.fontSize;
  const geo = element.computeGeo();
  const [cos, sin] = [geo.dx / geo.l, geo.dz / geo.l];
  const [n1, n2] = element.nodes.map((n) => (element.domain.nodes.get(n) as Node).coords);
  const [nx, nz] = influenceDirection(element, of.quantity, style);
  const by = reach / scale;

  const at = (x: number) => influenceAt(element, loadCase, of, x);
  const place = (x: number, value: number): [number, number] => [
    n1[0] + cos * x + nx * value * by,
    n1[2] + sin * x + nz * value * by,
  ];

  const samples = influencePositions(element, loadCase).map((x): [number, number] => [x, at(x)]);
  // a thousandth of the largest is well under a pixel: a column that only shortens, or round-off
  const negligible = 1e-3 / unit;
  if (samples.every(([, value]) => Math.abs(value) < negligible)) return null;

  const outline = [
    `${n1[0]},${n1[2]}`,
    ...samples.map(([x, value]) => place(x, value).join(',')),
    `${n2[0]},${n2[2]}`,
  ].join(' ');

  const hatch =
    style.fill === 'hatch'
      ? hatchPositions(samples, geo.l, HATCH_SPACING_PX / scale, 1 / reach)
          .map(([x, value]) => `M${place(x, 0)}L${place(x, value)}`)
          .join('')
      : '';

  const convert = isLengthOrdinate(of.quantity) ? appStore.convertLength : (value: number) => value;

  const decimals = appStore.numberFormatter.resolvedOptions().maximumFractionDigits ?? 3;

  const labels = labelPositions(element, loadCase, of)
    .map((x): [number, number] => [x, at(x)])
    .filter(([, value]) => Math.abs(value) >= negligible)
    .map(([x, value]) => {
      const [px, pz] = place(x, value);
      const [dx, dz] = resultLabelOffset({ fontSize, scale }, value, nx, nz);
      const { angle, anchor } = resultLabelOrientation(
        props.resultLabelMode,
        value,
        nx,
        nz,
        x,
        geo.l,
        nx * value * by + dx,
        cos,
        px + dx,
        (n1[0] + n2[0]) / 2
      );
      return { value, x: px + dx, z: pz + dz, text: appStore.numberFormatter.format(convert(value)), angle, anchor };
    })
    // too small for the decimals on show: a zero says nothing a bare line does not
    .filter((label) => Number(convert(label.value).toFixed(decimals)) !== 0);

  const pieces = [...new Set([0, ...elementBreaks(element, loadCase), geo.l])]
    .filter((x) => x >= 0 && x <= geo.l)
    .sort((a, b) => a - b);

  const degrees =
    style.showDegrees && !props.withoutDegrees
      ? pieces.slice(1).flatMap((b, i) => {
          const a = pieces[i];
          if (b - a < 1e-6) return [];

          const values = [0.1, 0.3, 0.5, 0.7, 0.9].map((t) => at(a + t * (b - a)));
          const degree = values.every((value) => Math.abs(value) < negligible) ? null : polynomialDegree(values);
          if (degree === null) return [];

          const middle = (a + b) / 2;
          const value = at(middle);
          // halfway out from the axis, or just outside the diagram where it is too thin for that
          const thin = Math.abs(value * reach) < 2 * fontSize;
          const shift = thin ? ((Math.sign(value) || 1) * fontSize * 0.9) / scale : -(value * by) / 2;
          const [x, z] = place(middle, value);
          return [{ x: x + nx * shift, z: z + nz * shift, text: `${degree}°` }];
        })
      : [];

  return { outline, hatch, labels, degrees, kind: influenceClass(of.quantity) };
});
</script>

<template>
  <g v-if="drawing" class="element element-1d influence-line">
    <g :class="drawing.kind" data-fit-ignore="results">
      <polyline
        :points="drawing.outline"
        vector-effect="non-scaling-stroke"
        stroke-linecap="round"
        stroke-linejoin="round"
        :style="viewerStore.diagramStyle.fill === 'solid' ? undefined : 'fill-opacity: 0'"
      />
      <path v-if="drawing.hatch" :d="drawing.hatch" class="hatch" vector-effect="non-scaling-stroke" />
      <template v-for="(degree, i) in drawing.degrees" :key="`degree-${i}`">
        <text
          v-for="background in [true, false]"
          :key="String(background)"
          :font-size="viewerStore.fontSize / scale"
          class="moment-label degree-label"
          :class="{ 'filter-text-label': background }"
          :x="degree.x"
          :y="degree.z"
          text-anchor="middle"
          dy="0.35em"
        >
          {{ degree.text }}
        </text>
      </template>
      <g
        v-for="(label, i) in drawing.labels"
        :key="i"
        :transform="`translate(${label.x} ${label.z}) rotate(${label.angle})`"
      >
        <text
          v-for="background in [true, false]"
          :key="String(background)"
          :font-size="viewerStore.fontSize / scale"
          class="moment-label"
          :class="{ 'filter-text-label': background }"
          font-weight="normal"
          :x="labelAnchorOffset(label.anchor, scale)"
          y="0"
          :text-anchor="label.anchor"
          dy="0.35em"
        >
          {{ label.text }}
        </text>
      </g>
    </g>
  </g>
</template>
