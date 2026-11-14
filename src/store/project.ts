// Utilities
import { defineStore } from 'pinia';
import { LinearStaticSolver, LoadCase, Beam2D } from 'ts-fem';
import { ref, computed, reactive } from 'vue';
import { max, min } from 'mathjs';
import {
  deleteElement,
  deleteNode,
  deserializeModel,
  executeModelMutationWithUndo,
  serializeModel,
  throttle,
} from '@/utils';
import { ensureDimensionId } from '@/utils/id';
import { useAppStore } from '@/store/app';
import { isDrawableBeam } from '@/utils/drawableBeam';
import { inPlaneValues } from '@/utils/dofValues';
import type { DimensionLine } from '@/types/dimension';
import {
  emptyDiagnostics,
  findMechanismIssues,
  solveIssue,
  validateSolverModel,
  type SolveDiagnostics,
  type SolveIssue,
} from '@/utils/validateSolverModel';
import { i18n } from '@/plugins/i18n';

export const useProjectStore = defineStore(
  'project',
  () => {
    const model = ref('LinearStaticSolver');
    const _solver = ref('');
    const solver = ref(new LinearStaticSolver());

    const nthEigenVector = ref(1);

    /**
     * The influence line workspace keeps its unit dislocations and support displacements in a
     * second load case, so they never combine with the real loads. The solver computes every
     * case it holds, so both stay solved side by side. Deserialising a file replaces the solver
     * with a single case one, hence created on demand.
     */
    const influenceLoadCase = () => {
      if (solver.value.loadCases.length < 2) {
        solver.value.loadCases.push(new LoadCase('influence', solver.value.domain));
      }

      return solver.value.loadCases[1];
    };

    /** The load case the app is editing and displaying, decided by the open tab. */
    const loadCase = computed(() =>
      useAppStore().workspace === 'influence'
        ? (solver.value.loadCases[1] ?? solver.value.loadCases[0])
        : solver.value.loadCases[0]
    );

    const defoScale = ref(1);
    const rotationScale = ref(1);
    const normalForceScale = ref(1);
    const bendingMomentScale = ref(1);
    const shearForceScale = ref(1);

    const selection: {
      label: number | string | null;
      type: string | null;
      x: number;
      y: number;
    } = reactive({
      label: null,
      type: null,
      x: -999,
      y: -999,
    });

    const selection2 = reactive<{
      nodes: string[];
      elements: string[];
      nodalLoads: number[];
      elementLoads: number[];
      prescribedBC: number[];
      dimensions: string[];
    }>({
      nodes: [],
      elements: [],
      nodalLoads: [],
      elementLoads: [],
      prescribedBC: [],
      dimensions: [],
    });

    const clearSelection = () => {
      selection.label = null;
      selection.type = null;
      selection.x = -999;
      selection.y = -999;
    };

    const clearSelection2 = () => {
      selection2.nodes = [];
      selection2.elements = [];
      selection2.nodalLoads = [];
      selection2.elementLoads = [];
      selection2.prescribedBC = [];
      selection2.dimensions = [];
    };

    /**
     * Drops whatever the selection names that the model no longer has. Clearing the model, a delete
     * or an undo can take an item away while it is selected, and the panels that list the selection
     * look each one up.
     */
    const pruneSelection2 = () => {
      const { domain } = solver.value;
      // the loads selected are those of the case on screen: the influence workspace selects its own
      const current = loadCase.value;
      const dimensionIds = new Set(dimensions.value.map((dim) => dim.id));

      // The same array back when nothing went, so the panels listing the selection are not redrawn.
      const keep = <T>(items: T[], exists: (item: T) => boolean) => {
        const kept = items.filter(exists);
        return kept.length === items.length ? items : kept;
      };

      selection2.nodes = keep(selection2.nodes, (label) => domain.nodes.has(label));
      selection2.elements = keep(selection2.elements, (label) => domain.elements.has(label));
      selection2.nodalLoads = keep(selection2.nodalLoads, (i) => i < (current?.nodalLoadList.length ?? 0));
      selection2.elementLoads = keep(selection2.elementLoads, (i) => i < (current?.elementLoadList.length ?? 0));
      selection2.prescribedBC = keep(selection2.prescribedBC, (i) => i < (current?.prescribedBC.length ?? 0));
      selection2.dimensions = keep(selection2.dimensions, (id) => dimensionIds.has(id));
    };

    const isAnythingSelected2 = () => {
      return (
        selection2.nodes.length > 0 ||
        selection2.elements.length > 0 ||
        selection2.nodalLoads.length > 0 ||
        selection2.elementLoads.length > 0 ||
        selection2.prescribedBC.length > 0 ||
        selection2.dimensions.length > 0
      );
    };

    const hover: {
      label: number | string | null;
      type: string | null;
      x: number;
      y: number;
    } = {
      label: null,
      type: null,
      x: -999,
      y: -999,
    };

    const nodes = computed(() => {
      return [...solver.value.domain.nodes.values()];
    });

    const materials = computed(() => {
      return [...solver.value.domain.materials.values()];
    });

    const crossSections = computed(() => {
      return [...solver.value.domain.crossSections.values()];
    });

    const solveDiagnostics = ref<SolveDiagnostics>(emptyDiagnostics());

    /**
     * Kinds of warning the user closed, for this session. Closing says "I know about unconnected
     * nodes", not "about node 5": adding nodes one at a time would otherwise bring the same
     * warning straight back. A different kind still shows, and errors cannot be dismissed at all,
     * they are why there are no results.
     */
    const dismissedWarnings = ref<string[]>([]);

    const visibleWarnings = computed(() =>
      solveDiagnostics.value.warnings.filter((issue) => !dismissedWarnings.value.includes(issue.code))
    );

    const dismissWarnings = () => {
      dismissedWarnings.value = [
        ...new Set([...dismissedWarnings.value, ...solveDiagnostics.value.warnings.map((issue) => issue.code)]),
      ];
    };

    const beams = computed(() => {
      const domain = solver.value.domain;
      return [...domain.elements.values()].filter((e) => isDrawableBeam(domain, e));
    });

    const _solve = () => {
      influenceLoadCase();
      solver.value.codeNumberGenerated = false;

      const diagnostics = validateSolverModel(solver.value);
      solveDiagnostics.value = diagnostics;

      if (diagnostics.errors.length > 0 || diagnostics.incomplete.length > 0) {
        for (const lc of solver.value.loadCases) lc.solved = false;
        return;
      }

      if (solver.value.domain.elements.size === 0 || solver.value.domain.nodes.size === 0) return;

      const failWith = (...issues: SolveIssue[]) => {
        solveDiagnostics.value = { ...diagnostics, errors: [...diagnostics.errors, ...issues] };
        for (const lc of solver.value.loadCases) lc.solved = false;
      };

      try {
        solver.value.solve();
      } catch (e) {
        // mathjs reports an exactly singular system, which for a structure means a mechanism.
        const isSingular = /singular/i.test(e instanceof Error ? e.message : String(e));

        failWith(
          isSingular
            ? solveIssue(
                'error',
                'SINGULAR_STIFFNESS_MATRIX',
                () => i18n.global.t('solveDiagnostics.issues.singularMatrix'),
                { summary: () => i18n.global.t('solveDiagnostics.issues.singularMatrixShort') }
              )
            : solveIssue('error', 'SOLVER_RUNTIME_EXCEPTION', () =>
                i18n.global.t('solveDiagnostics.issues.solverFailed')
              )
        );
        return;
      }

      // Insufficient supports are already reported by validateSolverModel before we get here.
      // What is left is a structure that is restrained on paper but still a mechanism, which
      // the solver answers with runaway displacements rather than an exception.
      const mechanismIssues = findMechanismIssues(solver.value);

      if (mechanismIssues.length > 0) {
        failWith(...mechanismIssues);
        return;
      }

      let maxDefo = 1e-32; //Math.max(Math.abs(max(r)), Math.abs(min(r)));
      let maxRotation = 1e-32;
      let maxNormalForce = 1e-32;
      let maxBendingMoment = 1e-32;
      let maxShearForce = 1e-32;

      for (const beam of solver.value.domain.elements.values()) {
        let def = (beam as Beam2D).computeGlobalDefl(loadCase.value, 10);

        const n = (beam as Beam2D).computeNormalForce(loadCase.value, 10).N as number[];
        const v = (beam as Beam2D).computeShearForce(loadCase.value, 10).V as number[];
        const m = (beam as Beam2D).computeBendingMoment(loadCase.value, 10).M as number[];

        if (model.value === 'LinearStaticSolver') {
          maxDefo = Math.max(
            maxDefo,
            Math.abs(max(def.u)),
            Math.abs(min(def.u)),
            Math.abs(max(def.w)),
            Math.abs(min(def.w))
          );
        } else if (model.value === 'EigenValueDynamicSolver') {
          def = (beam as Beam2D).computeGlobalEigenMode(loadCase.value, useProjectStore().nthEigenVector - 1, 10);

          maxDefo = Math.max(
            maxDefo,
            Math.abs(max(def.u)),
            Math.abs(min(def.u)),
            Math.abs(max(def.w)),
            Math.abs(min(def.w))
          );
        }

        maxNormalForce = Math.max(maxNormalForce, Math.abs(max(n)), Math.abs(min(n)));

        maxBendingMoment = Math.max(maxBendingMoment, Math.abs(max(m)), Math.abs(min(m)));

        maxShearForce = Math.max(maxShearForce, Math.abs(max(v)), Math.abs(min(v)));

        // an older build of the library evaluates no rotation, and then none is drawn
        const rotating = beam as unknown as { computeLocalRotation?: (lc: unknown, n: number) => number[] };

        if (typeof rotating.computeLocalRotation === 'function') {
          const phi = rotating.computeLocalRotation(loadCase.value, 10);

          maxRotation = Math.max(maxRotation, Math.abs(max(phi)), Math.abs(min(phi)));
        }
      }

      if (maxDefo === 1e-32 && loadCase.value.prescribedBC.length > 0) {
        for (const bc of loadCase.value.prescribedBC) {
          const { 0: ux, 2: uz } = inPlaneValues(bc.prescribedValues);
          maxDefo = Math.max(maxDefo, Math.abs(ux), Math.abs(uz));
        }
      }

      // Every diagram is scaled to its own largest value, which turns a quantity that is zero -
      // no normal force in a beam, say - into a full height plot of floating point dust. Such a
      // quantity gets no scale at all, so it is drawn flat on its axis.
      const NEGLIGIBLE_RATIO = 1e-6;
      const largestForce = Math.max(maxNormalForce, maxShearForce, maxBendingMoment);

      const scaleFor = (value: number, reference: number) => (value > reference * NEGLIGIBLE_RATIO ? 1 / value : 0);

      useProjectStore().defoScale = maxDefo > 1e-30 ? 1 / maxDefo : 0;
      // the rotation is what the beam does rather than what it carries, so it is scaled to itself
      useProjectStore().rotationScale = maxRotation > 1e-30 ? 1 / maxRotation : 0;
      useProjectStore().normalForceScale = scaleFor(maxNormalForce, largestForce);
      useProjectStore().bendingMomentScale = scaleFor(maxBendingMoment, largestForce);
      useProjectStore().shearForceScale = scaleFor(maxShearForce, largestForce);
    };

    const solve = throttle(_solve, 50);

    /*
     * The same solve, without waiting its turn.
     *
     * Every diagram is scaled to the largest value in the load case being drawn, and those scales
     * are worked out by the solve. Throttled, a solve asked for while one has just run is put off
     * for up to a twentieth of a second - long enough to paint a frame. That is harmless while the
     * case stays the same, but on changing workspace the other case's scale is applied to this
     * case's results: an influence line of order one drawn at the scale of a structure that deflects
     * by millimetres lands tens of thousands of pixels off screen, and is then pulled back into the
     * picture. Where the scales must be right for the first frame, this is the one to call.
     */
    const solveNow = _solve;

    const selectAll2 = () => {
      clearSelection2();

      for (const node of solver.value.domain.nodes.values()) {
        selection2.nodes.push(node.label);
      }

      for (const element of solver.value.domain.elements.values()) {
        selection2.elements.push(element.label);
      }

      for (let i = 0; i < loadCase.value.nodalLoadList.length; i++) {
        selection2.nodalLoads.push(i);
      }

      for (let i = 0; i < loadCase.value.elementLoadList.length; i++) {
        selection2.elementLoads.push(i);
      }

      for (let i = 0; i < loadCase.value.prescribedBC.length; i++) {
        selection2.prescribedBC.push(i);
      }

      for (const dim of dimensions.value) {
        selection2.dimensions.push(ensureDimensionId(dim));
      }
    };

    const deleteSelection2 = () => {
      executeModelMutationWithUndo(() => {
        // the case the workspace on screen is about, which is where its loads were selected
        const activeCase = loadCase.value;

        // The selected loads by what they are, not where they sit: deleting a node or an element
        // takes its loads with it, the rest of a list closes up, and the indices selected before
        // then name other loads - a window around one structure deleted a load on another.
        const picked = <T>(list: T[], indices: number[]) =>
          indices.map((i) => list[i]).filter((item): item is T => item !== undefined);
        const nodalLoads = picked(activeCase.nodalLoadList, selection2.nodalLoads);
        const elementLoads = picked(activeCase.elementLoadList, selection2.elementLoads);
        const prescribedBC = picked(activeCase.prescribedBC, selection2.prescribedBC);

        let toDelete = [];
        for (const element of selection2.elements) {
          toDelete.push(element);
        }

        for (const element of toDelete) {
          deleteElement(element, false);
        }

        toDelete = [];
        for (const node of selection2.nodes) {
          toDelete.push(node);
        }

        for (const node of toDelete) {
          deleteNode(node, false);
        }

        // whatever of them a node or an element did not already take with it
        const remove = <T>(list: T[], items: T[]) => {
          for (const item of items) {
            const i = list.indexOf(item);
            if (i === -1) continue;

            activeCase.solved = false;
            list.splice(i, 1);
          }
        };

        remove(activeCase.nodalLoadList, nodalLoads);
        remove(activeCase.elementLoadList, elementLoads);
        remove(activeCase.prescribedBC, prescribedBC);

        if (selection2.dimensions.length > 0) {
          const toDelete = new Set(selection2.dimensions);
          dimensions.value = dimensions.value.filter((dim) => !toDelete.has(ensureDimensionId(dim)));
        }

        clearSelection();
        clearSelection2();
      });
    };

    const dimensions = ref<DimensionLine[]>([]);

    return {
      loadCase,
      influenceLoadCase,
      solve,
      solveNow,
      model,
      selection,
      selection2,
      clearSelection,
      clearSelection2,
      pruneSelection2,
      deleteSelection2,
      selectAll2,
      isAnythingSelected2,
      hover,
      _solver,
      solver,
      nthEigenVector,
      defoScale,
      rotationScale,
      normalForceScale,
      bendingMomentScale,
      shearForceScale,

      nodes,
      beams,
      materials,
      crossSections,
      dimensions,
      solveDiagnostics,
      visibleWarnings,
      dismissWarnings,
    };
  },
  {
    persist: {
      pick: ['solver', 'dimensions', '_solver'],
      serializer: {
        serialize: (value) => {
          return serializeModel(value.solver, value.dimensions);
        },
        deserialize: (value) => {
          if (value === undefined) return { _solver: '' };
          return { _solver: value };
        },
      },
      afterHydrate: (ctx) => {
        // console.log(ctx.store.$state);
        if (ctx.store._solver === '') return;

        try {
          deserializeModel(ctx.store._solver, ctx.store.solver, ctx.store.dimensions);
        } catch (e) {
          console.error(e);
        }
      },
    },
  }
);
