// Utilities
import { defineStore } from 'pinia';
import { computed, reactive, ref, watch } from 'vue';
import type { ViewBox } from '@/utils/fitBounds';
import { defaultGridStep } from '@/utils/grid';
import { DEFAULT_DIAGRAM_STYLE, type DiagramStyle } from '@/utils/diagramStyle';
import { useAppStore } from './app';
import { useProjectStore } from './project';
import { useClipboardStore } from './clipboard';
import { compactScreen, hasStoredSettings } from '@/utils';

/** What the viewer shows of the model */
export type Analysis = 'static' | 'modal' | 'influence';
const ANALYSES: ReadonlySet<unknown> = new Set<Analysis>(['static', 'modal', 'influence']);

/** A figure of the Report tab: the structure with its loads, its reactions, a diagram, its deformed shape */
export type ReportFigure = 'loads' | 'eta' | 'reactions' | 'N' | 'V' | 'M' | 'w';
/** A paper the Report tab is laid out on */
export type ReportPaper = 'a4' | 'a3' | 'letter' | 'legal';
const DEFAULT_REPORT_FIGURES: readonly ReportFigure[] = ['loads', 'N', 'V', 'M', 'w'];
const REPORT_FIGURES: ReadonlySet<unknown> = new Set<ReportFigure>(['loads', 'reactions', 'N', 'V', 'M', 'w']);
const INFLUENCE_FIGURES: ReadonlySet<unknown> = new Set<ReportFigure>(['loads', 'eta', 'w']);
const REPORT_PAPERS: ReadonlySet<unknown> = new Set<ReportPaper>(['a4', 'a3', 'letter', 'legal']);

/**
 * What someone new starts with where it differs from what was offered before: the plot renderer and
 * hatched diagrams. Anyone who has used EduBeam in this browser keeps what they had - their saved
 * settings are read back over these, and those saved before these settings existed did not have
 * them, so for them the old defaults stand.
 */
const NEW_USER_DEFAULTS = { renderer: 'plot', fill: 'hatch' } as const;
const OLD_DEFAULTS = { renderer: 'classic', fill: DEFAULT_DIAGRAM_STYLE.fill } as const;

export const useViewerStore = defineStore(
  'viewer',
  () => {
    const defaults = hasStoredSettings('viewer') ? OLD_DEFAULTS : NEW_USER_DEFAULTS;
    const resultLabelMode = ref<'axis' | 'horizontal'>('axis');
    /** Sides, fill and degree labels of the internal force diagrams. */
    const diagramStyle = reactive<DiagramStyle>({ ...DEFAULT_DIAGRAM_STYLE, fill: defaults.fill });
    const showSupports = ref(true);
    const showNodeLabels = ref(true);
    const showElementLabels = ref(true);
    const showDimensions = ref(true);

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
      influenceLine: 1,
      normalForce: 1,
      shearForce: 1,
      bendingMoment: 1,
    });
    const resultScale = reactive(makeResultScale());
    /** Whether the rows those are set with are on screen. */
    const showScalePanel = ref(false);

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

    /**
     * Who draws the model. `plot` is the drawing by @edubeam/plot, which places labels where they do
     * not collide: what someone new starts with, while those who were here before keep the classic
     * one until they switch (see NEW_USER_DEFAULTS). `?renderer=` in a link sets it too.
     */
    const renderer = ref<'classic' | 'plot'>(defaults.renderer);

    /** The plot renderer reads the values of the member under the pointer beside its diagrams */
    const showReadout = ref(true);

    /** The Report tab: its figures one under another, or side by side */
    const reportLayout = ref<'column' | 'row'>('column');
    /** and which figures it shows */
    const reportFigures = ref<ReportFigure[]>([...DEFAULT_REPORT_FIGURES]);
    /** and of the influence lines, which have figures of their own */
    const reportInfluenceFigures = ref<ReportFigure[]>(['loads', 'eta']);
    /** and the guide lines across them, through member ends, load points and moment extremes */
    const reportGuides = ref(true);
    /** and the paper it is laid out on, as it prints: ISO where the units are metric, US Letter else */
    const reportPaper = ref<ReportPaper>(useAppStore().unitSystem === 'us' ? 'letter' : 'a4');
    const reportOrientation = ref<'portrait' | 'landscape'>('portrait');

    /**
     * Which analysis the viewer shows: `static`, forces and their results, `modal`, the masses and
     * the structure's natural modes of vibration, or `influence`, the unit dislocations whose
     * deflected shape is an influence line. The structure is the same; each shows its own loads.
     */
    const analysis = ref<Analysis>('static');
    /** The modal analysis' mode shape, a switch of its own: the static deformed shape keeps its state */
    const showModeShape = ref(true);
    /** Swing the mode shape; off (the default), it stands still at full amplitude until played. */
    const animateModes = ref(false);
    /** The influence line itself, drawn as a diagram, and the deflected shape it is read off */
    const showInfluenceLine = ref(true);
    const showInfluenceShape = ref(false);

    /**
     * What is drawn, as against what is switched on: the static results only in the static analysis,
     * the masses and the mode shape only in the modal one, the dislocations and their shape only
     * among the influence lines. The switches keep their state across a change of analysis.
     */
    const isStatic = computed(() => analysis.value === 'static');
    const isModal = computed(() => analysis.value === 'modal');
    const isInfluence = computed(() => analysis.value === 'influence');
    const drawNormalForce = computed(() => showNormalForce.value && isStatic.value);
    const drawShearForce = computed(() => showShearForce.value && isStatic.value);
    const drawBendingMoment = computed(() => showBendingMoment.value && isStatic.value);
    const drawDeformedShape = computed(() => showDeformedShape.value && isStatic.value);
    const drawReactions = computed(() => showReactions.value && isStatic.value);
    const drawInfluenceLine = computed(() => showInfluenceLine.value && isInfluence.value);
    const drawInfluenceShape = computed(() => showInfluenceShape.value && isInfluence.value);
    const drawLoads = computed(() => showLoads.value && !isModal.value);
    const drawMasses = computed(() => showLoads.value && isModal.value);

    /*
     * What is edited changes with the analysis between the real loads and the influence line's own
     * case, so what was selected or copied in one would index into the other.
     */
    watch(isInfluence, () => {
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
    });

    /** The display options: open where there is room for them beside the drawing, which a phone has not */
    const settingsOpen = ref(!compactScreen());

    /**
     * The settings this version added, as read back from storage: what one cannot be (written by
     * hand, or by a later version) goes back to its default rather than break the Report tab.
     */
    const sanitizeStored = () => {
      if (renderer.value !== 'classic' && renderer.value !== 'plot') renderer.value = 'classic';
      if (!ANALYSES.has(analysis.value)) analysis.value = 'static';
      if (typeof animateModes.value !== 'boolean') animateModes.value = false;
      if (typeof showModeShape.value !== 'boolean') showModeShape.value = true;
      if (typeof showReadout.value !== 'boolean') showReadout.value = true;
      if (reportLayout.value !== 'column' && reportLayout.value !== 'row') reportLayout.value = 'column';
      const lines: unknown = reportInfluenceFigures.value;
      reportInfluenceFigures.value = Array.isArray(lines)
        ? lines.filter((f): f is ReportFigure => INFLUENCE_FIGURES.has(f))
        : ['loads', 'eta'];
      const figures: unknown = reportFigures.value;
      reportFigures.value = Array.isArray(figures)
        ? figures.filter((f): f is ReportFigure => REPORT_FIGURES.has(f))
        : [...DEFAULT_REPORT_FIGURES];
      if (typeof reportGuides.value !== 'boolean') reportGuides.value = true;
      if (!REPORT_PAPERS.has(reportPaper.value)) reportPaper.value = 'a4';
      if (reportOrientation.value !== 'portrait' && reportOrientation.value !== 'landscape') {
        reportOrientation.value = 'portrait';
      }
    };

    const reset = () => {
      resultLabelMode.value = 'axis';
      // The look someone new starts with
      Object.assign(diagramStyle, DEFAULT_DIAGRAM_STYLE, { fill: NEW_USER_DEFAULTS.fill });
      showSupports.value = true;
      showNodeLabels.value = true;
      showElementLabels.value = true;
      showDimensions.value = true;

      showLoads.value = true;

      showNormalForce.value = false;
      showShearForce.value = false;
      showBendingMoment.value = true;
      showDeformedShape.value = true;
      showReactions.value = true;
      showInfluenceLine.value = true;
      showInfluenceShape.value = false;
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
      renderer.value = NEW_USER_DEFAULTS.renderer;
      showReadout.value = true;
      reportLayout.value = 'column';
      reportFigures.value = [...DEFAULT_REPORT_FIGURES];
      reportInfluenceFigures.value = ['loads', 'eta'];
      reportGuides.value = true;

      settingsOpen.value = !compactScreen();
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
      showDimensions,
      showSupports,
      showNormalForce,
      showShearForce,
      showBendingMoment,
      showDeformedShape,
      showReactions,
      showInfluenceLine,
      showInfluenceShape,
      resultScale,
      showScalePanel,
      analysis,
      drawNormalForce,
      drawShearForce,
      drawBendingMoment,
      drawDeformedShape,
      drawReactions,
      drawInfluenceLine,
      drawInfluenceShape,

      showGrid,
      snapToGrid,
      gridStep,
      showCrosshair,
      showMechanisms,
      animateMechanisms,
      resultsScalePx_: resultsScalePx_,

      fontSize,
      renderer,
      showReadout,
      reportLayout,
      reportFigures,
      reportInfluenceFigures,
      reportGuides,
      reportPaper,
      reportOrientation,

      supportSize,

      settingsOpen,
      animateModes,
      showModeShape,
      drawLoads,
      drawMasses,

      reset,
      sanitizeStored,
    };
  },
  { persist: { afterHydrate: ({ store }) => store.sanitizeStored() } }
);
