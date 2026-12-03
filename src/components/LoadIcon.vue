<script setup lang="ts">
import type { ToolLoadKind } from '@/utils/toolTarget';

/** A small line drawing of a load, in the text colour, in the hand of SupportIcon. */
withDefaults(defineProps<{ type: ToolLoadKind | 'nodalForce'; size?: number }>(), { size: 24 });
</script>

<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.5"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <!-- One arrow down onto a point -->
    <template v-if="type === 'force'">
      <line x1="12" y1="3" x2="12" y2="19" />
      <polyline points="7.5,14.5 12,19.5 16.5,14.5" />
      <line x1="5" y1="21.5" x2="19" y2="21.5" />
    </template>

    <!-- One arrow down onto a node -->
    <template v-else-if="type === 'nodalForce'">
      <line x1="12" y1="2" x2="12" y2="15.5" />
      <polyline points="7.5,11 12,16 16.5,11" />
      <circle cx="12" cy="20" r="2" fill="currentColor" />
    </template>

    <!-- Three quarters of a circle round the node, turning counter-clockwise as the drawing shows a
         positive moment, a filled head at its end -->
    <template v-else-if="type === 'moment'">
      <path d="M5 13 A7 7 0 1 0 12.5 6" />
      <path d="M8.5 6 L12.75 3 L12.75 9 Z" fill="currentColor" stroke-width="1" />
      <circle cx="12" cy="13" r="1.25" fill="currentColor" />
    </template>

    <!-- Arrows growing along the member under a sloping line -->
    <template v-else-if="type === 'trapezoidal'">
      <line x1="3" y1="15" x2="21" y2="4" />
      <line x1="2" y1="20.5" x2="22" y2="20.5" />
      <template
        v-for="[x, top] in [
          [5, 13.8],
          [12, 9.5],
          [19, 5.2],
        ]"
        :key="x"
      >
        <line :x1="x" :y1="top" :x2="x" y2="17.5" />
        <polyline :points="`${x - 2.5},14.5 ${x},17.5 ${x + 2.5},14.5`" />
      </template>
    </template>

    <!-- A thermometer over the member -->
    <template v-else-if="type === 'temperature'">
      <path d="M10 13.5 V5 a2 2 0 0 1 4 0 V13.5 a3.5 3.5 0 1 1 -4 0 Z" />
      <circle cx="12" cy="16.25" r="1.5" fill="currentColor" />
      <line x1="12" y1="8" x2="12" y2="14.5" />
      <line x1="2" y1="21.5" x2="22" y2="21.5" />
    </template>

    <!-- A weight with its handle, as a mass is drawn on a scale -->
    <template v-else-if="type === 'mass'">
      <circle cx="12" cy="5.5" r="2.5" />
      <path d="M7.5 9.5 H16.5 L19.5 20.5 H4.5 Z" fill="currentColor" />
    </template>

    <!-- Small weights standing all along a member -->
    <template v-else-if="type === 'memberMass'">
      <line x1="2" y1="20.5" x2="22" y2="20.5" />
      <path
        v-for="x in [5, 12, 19]"
        :key="x"
        :d="`M${x - 2} 11 H${x + 2} L${x + 3.25} 18 H${x - 3.25} Z`"
        fill="currentColor"
        stroke-width="1"
      />
    </template>

    <!-- A member opened at a hinge, its two sides turned against each other -->
    <template v-else-if="type === 'deformation'">
      <line x1="1.5" y1="16" x2="9" y2="16" />
      <line x1="15" y1="16" x2="22.5" y2="16" />
      <circle cx="12" cy="16" r="3" />
      <path d="M3.5 11.5 A8 8 0 0 1 8 5.5" />
      <path d="M6 3.5 L10.5 4.5 L8 8.5 Z" fill="currentColor" stroke-width="1" />
      <path d="M20.5 11.5 A8 8 0 0 0 16 5.5" />
      <path d="M18 3.5 L13.5 4.5 L16 8.5 Z" fill="currentColor" stroke-width="1" />
    </template>

    <!-- A support moved down from where it was, dashed -->
    <template v-else-if="type === 'settlement'">
      <polygon points="9,2.5 4,10 14,10" stroke-dasharray="2 2" opacity="0.7" />
      <polygon points="9,13 4,20.5 14,20.5" />
      <line x1="19" y1="3" x2="19" y2="19.5" />
      <polyline points="16,16.5 19,20 22,16.5" />
    </template>

    <!-- A row of arrows under one line -->
    <template v-else>
      <line x1="3" y1="5" x2="21" y2="5" />
      <template v-for="x in [5, 12, 19]" :key="x">
        <line :x1="x" y1="5" :x2="x" y2="17" />
        <polyline :points="`${x - 2.5},14 ${x},17.5 ${x + 2.5},14`" />
      </template>
      <line x1="2" y1="20.5" x2="22" y2="20.5" />
    </template>
  </svg>
</template>
