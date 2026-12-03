<script setup lang="ts">
/** Equilibrium sums written as on paper: in symbols, then with the values put in, then the result. */
import { EDITOR_SIZES } from '@/utils/plotDrawing';
import { momentArc } from '@/utils/freeBodyDrawing';
import type { ShownSum, ShownTerm } from '@/utils/equilibriumSums';

defineProps<{ sums: readonly ShownSum[] }>();

/** The term under the pointer, or the one last tapped */
const hovered = defineModel<string | null>('hovered', { default: null });
const toggleHovered = (key: string) => (hovered.value = hovered.value === key ? null : key);

/** Counter-clockwise, positive in both axis conventions: the moment sum's sign */
const RING = momentArc({ x: 0, y: 0 }, EDITOR_SIZES.arc, true, { x: 0, y: -1 });

/** Whether the line in symbols would read the same as the one in numbers: only loads in it */
const allKnown = (terms: readonly ShownTerm[]) => terms.every((t) => !t.symbol);
</script>

<template>
  <div class="sums">
    <template v-for="sum in sums" :key="sum.symbol + sum.axis">
      <div class="lhs">
        <!-- The way the sum counts positive: two ways are possible, so it is drawn -->
        <svg class="direction" :viewBox="sum.pointing === null ? '-23 -23 46 46' : '-9 -9 18 18'" aria-hidden="true">
          <template v-if="sum.pointing === null">
            <path :d="RING.path" fill="none" stroke="currentColor" stroke-width="3" />
            <polygon :points="RING.head" fill="currentColor" />
          </template>
          <g v-else :transform="`rotate(${sum.pointing})`">
            <line x1="-8" y1="0" x2="3" y2="0" stroke="currentColor" stroke-width="1.5" />
            <polygon points="8,0 2,-3.5 2,3.5" fill="currentColor" />
          </g>
        </svg>
        <span
          ><span class="symbol">Σ{{ sum.symbol }}</span
          ><sub>{{ sum.axis }}</sub></span
        >
      </div>
      <div class="rhs">
        <template v-if="sum.terms.length">
          <!-- In symbols -->
          <div v-if="!allKnown(sum.terms)" class="line">
            <span class="eq">=</span>
            <span
              v-for="(t, i) in sum.terms"
              :key="t.key"
              class="term"
              :style="{ color: t.color }"
              @pointerenter="(e: PointerEvent) => e.pointerType === 'mouse' && (hovered = t.key)"
              @pointerleave="(e: PointerEvent) => e.pointerType === 'mouse' && (hovered = null)"
              @pointerup="(e: PointerEvent) => e.pointerType !== 'mouse' && toggleHovered(t.key)"
            >
              <span v-if="i > 0 || t.sign < 0" class="op">{{ t.sign < 0 ? '−' : '+' }}</span>
              <template v-if="!t.symbol">{{ t.value }}</template>
              <template v-else
                ><span class="symbol">{{ t.symbol.letter }}</span
                ><sub>{{ t.symbol.sub }}</sub></template
              ><span v-if="t.factor" class="factor"
                >·{{ t.factor.fn }}
                <template v-if="t.factor.angleSub"
                  ><span class="symbol">α</span><sub>{{ t.factor.angleSub }}</sub></template
                ><template v-else>{{ t.factor.value }}</template></span
              >
            </span>
          </div>
          <!-- In numbers -->
          <div class="line">
            <span class="eq">=</span>
            <span v-for="(t, i) in sum.terms" :key="t.key" class="term">
              <span v-if="i > 0 || t.sign < 0" class="op">{{ t.sign < 0 ? '−' : '+' }}</span>
              {{ t.value }}<span v-if="t.factor" class="factor">·{{ t.factor.fn }} {{ t.factor.value }}</span>
            </span>
          </div>
        </template>
        <div class="line">
          <span class="eq">=</span>
          <span class="font-weight-medium">{{ sum.total }}</span>
          <span class="unit">{{ sum.unit }}</span>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.symbol {
  font-style: italic;
}
.sums {
  display: grid;
  grid-template-columns: auto 1fr;
  column-gap: 0.5em;
  row-gap: 0.6em;
  font-size: 0.875rem;
  font-variant-numeric: tabular-nums;
  line-height: 1.6;
}
.lhs {
  display: flex;
  align-self: start;
  align-items: center;
  gap: 0.3em;
  white-space: nowrap;
}
.direction {
  width: 1.5em;
  height: 1.5em;
  overflow: visible;
}
.line {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  column-gap: 0.35em;
}
.eq {
  margin-right: 0.15em;
}
.term {
  white-space: nowrap;
}
.op {
  margin-right: 0.25em;
}
.factor {
  margin-left: 0.1em;
  opacity: 0.8;
}
.unit {
  opacity: 0.6;
}
sub {
  font-size: 0.7em;
}
</style>
