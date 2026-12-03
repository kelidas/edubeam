// Utilities
import { defineStore } from 'pinia';
import { computed, reactive, ref, watch } from 'vue';
import type { ViewBox } from '@/utils/fitBounds';
import { defaultGridStep } from '@/utils/grid';
import { DEFAULT_DIAGRAM_STYLE, type DiagramStyle } from '@/utils/diagramStyle';
import { useAppStore } from './app';
import { useProjectStore } from './project';
import { useClipboardStore } from './clipboard';

export const useViewerStore = defineStore(
  'viewer',
  () => {
    const resultLabelMode = ref<'axis' | 'horizontal'>('axis');
    /** Sides, fill and degree labels of the internal force diagrams. */
    const diagramStyle = reactive<DiagramStyle>({ ...DEFAULT_DIAGRAM_STYLE });
    const showSupports = ref(true);
    const showNodeLabels = ref(true);
    const showElementLabels = ref(true);

    const showLoads = ref(true);

    const showNormalForce = ref(false);
    const showShearForce = ref(false);
    const showBendingMoment = ref(true);
    const showDeformedShape = ref(true);
    const showReactions = ref(true);

    /**
     * Per quantity multiplier on top of the automatic scale, so a diagram that comes out too flat or
     * too tall can be adjusted without touching the others.
     */
    const makeResultScale = () => ({
      deformedShape: 1,
      influenceShape: 1,
      normalForce: 1,
      shearForce: 1,
      bendingMoment: 1,
    });
    const resultScale = reactive(makeResultScale());
    /** Whether the rows those are set with are on screen. */
    const showScalePanel = ref(false);

    /**
     * Which analysis the viewer shows: `static`, forces and their results, or `influence`, the unit
     * dislocations whose deflected shape is an influence line. The structure is the same; each shows
     * its own loads.
     */
    const analysis = ref<'static' | 'influence'>('static');
    /** The influence line's deflected shape, a switch of its own: the static one keeps its state */
    const showInfluenceShape = ref(true);

    const isStatic = computed(() => analysis.value === 'static');
    const drawNormalForce = computed(() => showNormalForce.value && isStatic.value);
    const drawShearForce = computed(() => showShearForce.value && isStatic.value);
    const drawBendingMoment = computed(() => showBendingMoment.value && isStatic.value);
    const drawDeformedShape = computed(() => showDeformedShape.value && isStatic.value);
    const drawReactions = computed(() => showReactions.value && isStatic.value);
    const drawInfluenceShape = computed(() => showInfluenceShape.value && analysis.value === 'influence');

    /*
     * What is edited changes with the analysis between the real loads and the influence line's own
     * case, so what was selected or copied in one would index into the other.
     */
    watch(
      () => analysis.value === 'influence',
      () => {
        const project = useProjectStore();
        project.influenceLoadCase();
        project.clearSelection();
        project.clearSelection2();
        useClipboardStore().select({
          nodes: [],
          elements: [],
          nodalLoads: [],
          elementLoads: [],
          prescribedBC: [],
          dimensions: [],
        });
        // before the first frame of the analysis arriving, or its results are drawn to the other
        // case's scale - see solveNow
        project.solveNow();
      }
    );

    const colors = reactive({
      normalForce: '#2222ff', // used
      shearForce: '#00af00', // used
      bendingMoment: '#ff2222', // used
      deformedShape: '#555555', // used
      loads: '#ff8700', // used
      nodes: '#000000',
      elements: '#000000',
      reactions: '#a020f0', // used
    });

    const showGrid = ref(true);
    const snapToGrid = ref(true);
    // In metres, like the model; a fresh grid starts at a round step of the length unit
    const gridStep = ref(defaultGridStep(useAppStore().units.Length));
    const showCrosshair = ref(true);
    /** Outline how a structure that is not held can still move. */
    const showMechanisms = ref(true);
    /** Swing that outline; off, it is drawn standing still. */
    const animateMechanisms = ref(true);
    const resultsScalePx_ = ref(48);

    const supportSize = ref(1);

    const fontSize = ref(14);

    const settingsOpen = ref(true);

    const reset = () => {
      resultLabelMode.value = 'axis';
      Object.assign(diagramStyle, DEFAULT_DIAGRAM_STYLE);
      showSupports.value = true;
      showNodeLabels.value = true;
      showElementLabels.value = true;

      showLoads.value = true;

      showNormalForce.value = false;
      showShearForce.value = false;
      showBendingMoment.value = true;
      showDeformedShape.value = true;
      showReactions.value = true;
      showInfluenceShape.value = true;
      Object.assign(resultScale, makeResultScale());
      showScalePanel.value = false;

      colors.normalForce = '#2222ff';
      colors.shearForce = '#00af00';
      colors.bendingMoment = '#ff2222';
      colors.deformedShape = '#555555';
      colors.loads = '#ff8700';
      colors.nodes = '#000000';
      colors.elements = '#000000';
      colors.reactions = '#a020f0';

      showGrid.value = true;
      snapToGrid.value = true;
      gridStep.value = defaultGridStep(useAppStore().units.Length);
      showCrosshair.value = true;
      showMechanisms.value = true;
      animateMechanisms.value = true;
      resultsScalePx_.value = 48;
      supportSize.value = 1;

      fontSize.value = 14;

      settingsOpen.value = true;
    };

    /**
     * The export dialog asking the drawing for a window.
     *
     * The dialog steps aside, the viewer switches to `MouseMode.PICK_WINDOW`, and the
     * rectangle the user drags is handed back through here — `null` when they cancel.
     * A plain resolver rather than state, because nothing needs to render it.
     */
    let windowPickResolver: ((box: ViewBox | null) => void) | null = null;

    const pickWindow = () =>
      new Promise<ViewBox | null>((resolve) => {
        windowPickResolver?.(null);
        windowPickResolver = resolve;
      });

    const finishWindowPick = (box: ViewBox | null) => {
      const resolve = windowPickResolver;

      windowPickResolver = null;
      resolve?.(box);
    };

    return {
      pickWindow,
      finishWindowPick,
      resultLabelMode,
      diagramStyle,
      colors,
      showNodeLabels,
      showLoads,
      showElementLabels,
      showSupports,
      showNormalForce,
      showShearForce,
      showBendingMoment,
      showDeformedShape,
      showReactions,
      showInfluenceShape,
      resultScale,
      showScalePanel,
      analysis,
      drawNormalForce,
      drawShearForce,
      drawBendingMoment,
      drawDeformedShape,
      drawReactions,
      drawInfluenceShape,

      showGrid,
      snapToGrid,
      gridStep,
      showCrosshair,
      showMechanisms,
      animateMechanisms,
      resultsScalePx_: resultsScalePx_,

      fontSize,

      supportSize,

      settingsOpen,

      reset,
    };
  },
  { persist: true }
);
