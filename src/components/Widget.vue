<script lang="ts" setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { useThemeName } from '@/utils/theme';
import SVGElementViewer from '@/components/SVGElementViewer.vue';

import { useProjectStore } from '@/store/project';
import { useLayoutStore, type Widget } from '@/store/layout';

/** The previews drawn on the theme's canvas, as the editor is */
const themeName = useThemeName();
const projectStore = useProjectStore();
const layoutStore = useLayoutStore();

const props = defineProps<{ widget: Widget }>();

/**
 * A widget never runs past the bottom of the space it floats in. Its height is what it shows, capped
 * by that space alone - never by where it is, so dragging it does not change it - and its content
 * scrolls inside. The drag is what stops at the bottom: the frame is told the card's real height, so
 * its limits hold, and a widget whose content grows past the bottom moves up instead.
 */
const MARGIN = 8;
// The draggable frame; it measures its space once when it mounts, so it is asked again on every resize
const frame = ref<{ $el: HTMLElement; checkParentSize?: () => void } | null>(null);
const card = ref<{ $el: HTMLElement } | null>(null);
const top = ref(props.widget.props.y);
const spaceHeight = ref(Number.POSITIVE_INFINITY);
const cardHeight = ref(200);
const left = ref(props.widget.props.x);
const spaceWidth = ref(Number.POSITIVE_INFINITY);
const cardWidth = ref(400);
const maxWidth = computed(() => Math.max(240, spaceWidth.value - 2 * MARGIN));
const maxHeight = computed(() => Math.max(120, spaceHeight.value - 2 * MARGIN));

/**
 * The height it was opened with or dragged to; without one it is as tall as its content. A widget
 * that fills what it is given - a table, a drawing that grows - asks for one.
 */
const sized = ref<number | undefined>(props.widget.props.h);
/** The same of its width; one that does not fit its content is 400 px unless it asks for another */
const sizedWidth = ref<number | undefined>(props.widget.props.w ?? (props.widget.props.fit ? undefined : 400));
const onResize = (x: number, y: number, w: number, h: number) => {
  left.value = x;
  top.value = y;
  // Dragged by a side, it keeps following its content the other way
  if (sizedWidth.value || Math.abs(w - cardWidth.value) > 1) sizedWidth.value = w;
  if (sized.value || Math.abs(h - cardHeight.value) > 1) sized.value = h;
};
const onDrag = (x: number, y: number) => {
  left.value = x;
  top.value = y;
};

const measureSpace = () => {
  const space = frame.value?.$el.parentElement;
  if (!space) return;
  const box = space.getBoundingClientRect();
  // The space can reach below the window; the room is to whichever bottom comes first
  spaceHeight.value = Math.min(box.bottom, window.innerHeight) - box.top;
  spaceWidth.value = box.width;
};

/** Up or left, if a card this big would reach past the bottom or the right edge where it is */
const keepInside = (height: number, width: number) => {
  const rightmost = spaceWidth.value - width - MARGIN;
  if (!sizedWidth.value && left.value > rightmost) left.value = Math.max(MARGIN, rightmost);
  const lowest = spaceHeight.value - height - MARGIN;
  if (top.value > lowest) top.value = Math.max(MARGIN, lowest);
};

let observer: ResizeObserver | undefined;
onMounted(() => {
  measureSpace();
  const space = frame.value?.$el.parentElement;
  const el = card.value?.$el;
  observer = new ResizeObserver(() => {
    measureSpace();
    frame.value?.checkParentSize?.();
    if (!el) return;
    if (sized.value) sized.value = Math.min(sized.value, maxHeight.value);
    const height = sized.value ?? el.offsetHeight;
    // Moved first, sized after: the frame caps a new height at the room below its top as it stands
    const width = sizedWidth.value ?? el.offsetWidth;
    keepInside(height, width);
    void nextTick(() => {
      cardHeight.value = height;
      cardWidth.value = width;
    });
  });
  if (space) observer.observe(space);
  if (el) observer.observe(el);
  window.addEventListener('resize', measureSpace);
});
onBeforeUnmount(() => {
  observer?.disconnect();
  window.removeEventListener('resize', measureSpace);
});
</script>

<template>
  <!--
    The frame could always be dragged by a corner, but nothing inside followed: the card kept its
    natural size, so a widget full of numbers could not be made bigger to read them. Dragged, the card
    fills the frame and its content scrolls within it.
  -->
  <vue-draggable-resizable
    ref="frame"
    :w="sizedWidth ?? cardWidth"
    :min-width="240"
    :min-height="160"
    :x="left"
    :y="top"
    :h="sized ?? cardHeight"
    :parent="true"
    :active="true"
    :prevent-deactivation="true"
    drag-handle=".drag-handle"
    @dragging="onDrag"
    @drag-stop="onDrag"
    @resizing="onResize"
    @resize-stop="onResize"
  >
    <v-card
      ref="card"
      class="widget-card"
      :style="{
        maxHeight: `${maxHeight}px`,
        height: sized ? '100%' : undefined,
        ...(sizedWidth ? {} : { width: 'max-content', minWidth: '240px', maxWidth: `${maxWidth}px` }),
      }"
    >
      <div class="d-flex drag-handle flex-grow-0">
        <div class="d-flex align-center flex-grow-1">
          <div v-if="props.widget.props.label" style="width: 64px; height: 48px">
            <SVGElementViewer
              v-if="projectStore.solver.domain.elements.has(String(props.widget.props.label))"
              :theme="themeName"
              class="overflow-hidden pa-1"
              :solver="projectStore.solver"
              :nodes="[]"
              :elements="[projectStore.solver.domain.getElement(String(props.widget.props.label))]"
              :padding="1"
              :mobile-padding="1"
              no-fit-for-results
            />
          </div>
          <div class="d-flex flex-column w-100 mb-1 px-3">
            <div v-if="props.widget.title" class="text-h6">{{ props.widget.title }}</div>
            <div v-if="props.widget.props.label">{{ $t('common.element') }} {{ props.widget.props.label }}</div>
          </div>
        </div>
        <div class="">
          <v-btn
            v-if="props.widget.closable"
            icon="mdi-close"
            size="small"
            variant="text"
            small
            class="ml-1"
            @click.prevent.stop="layoutStore.removeWidget(props.widget.id)"
          />
        </div>
      </div>
      <div class="widget-content">
        <component :is="props.widget.component" v-bind="props.widget.props" />
      </div>
    </v-card>
  </vue-draggable-resizable>
</template>

<style scoped>
.widget-card {
  pointer-events: auto;
  display: flex;
  flex-direction: column;
}
.widget-content {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
}

/*
 * Two things kept the corner from being grabbed.
 *
 * The widgets sit in a full screen layer that lets pointer events through to the drawing, and only
 * the card takes them back. The resize handles are siblings of that card inside the frame, so they
 * inherited the layer's `pointer-events: none` and could be aimed at but never hit.
 *
 * The other half - the handles being hidden until the widget is "active", which it becomes only
 * when a press lands on the title bar - is settled on the frame itself with `active` and
 * `prevent-deactivation`, rather than by overriding the library's own display rule.
 */
/*
 * The frame is resized from its edges and corners, as a window is, rather than from marks drawn on
 * it. The library's handles are small grey squares sitting outside the frame; they are kept, made
 * invisible, and stretched along each side so the whole edge answers - which is what a pointer
 * looks for, and it costs no space in a widget that is mostly numbers.
 */
:deep(.handle) {
  pointer-events: auto;
  background: transparent;
  border: none;
}

/* The two sides, full height, half in and half out of the frame. */
:deep(.handle-ml),
:deep(.handle-mr) {
  top: 0;
  margin-top: 0;
  height: 100%;
  width: 8px;
}

:deep(.handle-ml) {
  left: -4px;
}

:deep(.handle-mr) {
  right: -4px;
}

/* And the top and bottom, full width. */
:deep(.handle-tm),
:deep(.handle-bm) {
  left: 0;
  margin-left: 0;
  width: 100%;
  height: 8px;
}

:deep(.handle-tm) {
  top: -4px;
}

:deep(.handle-bm) {
  bottom: -4px;
}

/* The corners sit over the sides, since a corner resizes both ways and is what is aimed at there. */
:deep(.handle-tl),
:deep(.handle-tr),
:deep(.handle-bl),
:deep(.handle-br) {
  width: 14px;
  height: 14px;
  z-index: 1;
}

:deep(.handle-tl) {
  top: -5px;
  left: -5px;
}

:deep(.handle-tr) {
  top: -5px;
  right: -5px;
}

:deep(.handle-bl) {
  bottom: -5px;
  left: -5px;
}

:deep(.handle-br) {
  bottom: -5px;
  right: -5px;
}

/* The dashed outline marked the frame as active; a window edge says that better. */
.vdr {
  border: none;
}
</style>
