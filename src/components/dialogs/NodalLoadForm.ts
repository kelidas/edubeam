import { ref, computed, type Ref } from 'vue';
import { DofID, type LoadCase, type NodalLoad, type PrescribedDisplacement } from '@edubeam/fem';
import { useAppStore } from '@/store/app';
import { useProjectStore } from '@/store/project';
import { parseFloat2 } from '@/utils';
import { ofReaction } from '@/utils/influenceLine';
import { inPlaneValues } from '@/utils/dofValues';
import { globalToNode, isTurned, nodeLcsAngle, nodeToGlobal } from '@/utils/nodalLcs';

export type NodalLoadKind = 'force' | 'displacement';

export function useNodalLoadForm(loadTypeRef: Ref<NodalLoadKind>, nodeIdRef: Ref<string | number | undefined>) {
  const appStore = useAppStore();
  const projectStore = useProjectStore();

  const selectedNode = computed(() => projectStore.solver.domain.nodes.get(nodeIdRef.value));
  /** DOFs supported (constrained) at the target node - only those can carry a prescribed displacement. */
  const nodeBcs = computed<Set<number>>(() => selectedNode.value?.bcs ?? new Set());

  // Every input holds a string in display units; the `real*` computeds below are the model (SI) values.
  const fx = ref(`${appStore.convertForce(0)}`);
  const fz = ref(`${appStore.convertForce(0)}`);
  const my = ref('0');
  /** A force on a turned node given in the node's own axes rather than the global ones. */
  const inNodeAxes = ref(false);

  const mainLabel = computed(() => (loadTypeRef.value === 'force' ? 'F' : 'D'));
  const momentLabel = computed(() => (loadTypeRef.value === 'force' ? 'M' : 'R'));
  const mainUnits = computed(() =>
    loadTypeRef.value === 'force' ? appStore.units.Force : appStore.units.Displacement
  );
  const momentUnits = computed(() => (loadTypeRef.value === 'force' ? appStore.units.Moment : 'rad'));

  const toMain = (value: number) =>
    loadTypeRef.value === 'force' ? appStore.convertForce(value) : appStore.convertDisplacement(value);
  const fromMain = (value: string) =>
    loadTypeRef.value === 'force'
      ? appStore.convertInverseForce(parseFloat2(value))
      : appStore.convertInverseDisplacement(parseFloat2(value));
  // A prescribed rotation is stored and displayed in radians - no conversion.
  const toMoment = (value: number) => (loadTypeRef.value === 'force' ? appStore.convertMoment(value) : value);
  const fromMoment = (value: string) =>
    loadTypeRef.value === 'force' ? appStore.convertInverseMoment(parseFloat2(value)) : parseFloat2(value);

  const realFx = computed(() => fromMain(fx.value));
  // `vertical` is its own inverse, so the same call serves both ways
  const realFz = computed(() => appStore.vertical(fromMain(fz.value)));
  const realMy = computed(() => fromMoment(my.value));

  /** A node whose axes are turned: a turned support. */
  const turnedNode = computed(() => isTurned(selectedNode.value));

  /** Whether the components are in the node's own axes: a force when asked to, a settlement always. */
  const primed = computed(() => turnedNode.value && (loadTypeRef.value === 'displacement' || inNodeAxes.value));
  const mark = computed(() => (primed.value ? '′' : ''));
  const axesAngle = computed(() => (primed.value ? nodeLcsAngle(selectedNode.value) : 0));

  /** As many digits as are worth showing, so a turned 10 does not read 8.660254037844387. */
  const shown = (v: number) => String(Number(v.toPrecision(12)));

  /**
   * Switching the axes keeps the force where it is: the fields are rewritten with its components in
   * the other axes, rather than the same numbers suddenly pointing elsewhere.
   */
  const setInNodeAxes = (toNodeAxes: boolean) => {
    if (inNodeAxes.value === toNodeAxes) return;

    inNodeAxes.value = toNodeAxes;
    const turned = (toNodeAxes ? globalToNode : nodeToGlobal)(selectedNode.value, realFx.value, realFz.value);
    // Turning leaves round-off where a component should vanish: 10 kN down, in axes turned back, has
    // an x of 2e-12; that is zero, not a number to show
    const size = Math.max(...turned.map(Math.abs));
    const [x, z] = turned.map((v) => (Math.abs(v) < 1e-12 * size ? 0 : v));

    fx.value = shown(appStore.convertForce(x));
    fz.value = shown(appStore.vertical(appStore.convertForce(z)));
  };

  /** Fills the inputs (display units) from an existing load (model units). */
  const setFromLoad = (load: NodalLoad | PrescribedDisplacement) => {
    // a load from an older link may lack a component; read it as the zero the solver takes it for
    const values = inPlaneValues('prescribedValues' in load ? load.prescribedValues : load.values);

    fx.value = String(toMain(values[DofID.Dx]));
    fz.value = String(appStore.vertical(toMain(values[DofID.Dz])));
    my.value = String(toMoment(values[DofID.Ry]));
    // set with the values it belongs to, so opening a load converts nothing
    inNodeAxes.value = 'lcs' in load && load.lcs === true;
  };

  /** Writes the inputs back to an existing load, converting to model units. */
  const applyToLoad = (load: NodalLoad | PrescribedDisplacement) => {
    const values = 'prescribedValues' in load ? load.prescribedValues : load.values;

    values[DofID.Dx] = realFx.value;
    values[DofID.Dz] = realFz.value;
    values[DofID.Ry] = realMy.value;
    if ('lcs' in load) load.lcs = inNodeAxes.value && turnedNode.value;
  };

  /**
   * A unit movement of the support, whose deflected shape is the influence line of its reaction as it
   * is drawn: up, or along +x for a reaction that is level. In the first direction it holds.
   */
  const applyInfluenceDefaults = () => {
    const node = selectedNode.value;
    if (!node) return;

    const dof = [DofID.Dz, DofID.Dx, DofID.Ry].find((d) => nodeBcs.value.has(d));
    const sign = dof === undefined || dof === DofID.Ry ? 1 : -Math.sign(ofReaction(node, dof, 1).divisor);

    fx.value = dof === DofID.Dx ? String(sign) : '0';
    fz.value = dof === DofID.Dz ? String(appStore.vertical(sign)) : '0';
    my.value = dof === DofID.Ry ? String(sign) : '0';
  };

  /** Creates a new load of the currently selected type on the given load case. */
  const createLoad = (loadCase: LoadCase, nodeId: string | number) => {
    const values = { [DofID.Dx]: realFx.value, [DofID.Dz]: realFz.value, [DofID.Ry]: realMy.value };

    return loadTypeRef.value === 'force'
      ? loadCase.createNodalLoad(nodeId, values, inNodeAxes.value && turnedNode.value)
      : loadCase.createPrescribedDisplacement(nodeId, values);
  };

  return {
    appStore,
    projectStore,
    selectedNode,
    nodeBcs,
    mainLabel,
    momentLabel,
    mainUnits,
    momentUnits,
    fx,
    fz,
    my,
    realFx,
    realFz,
    realMy,
    inNodeAxes,
    setInNodeAxes,
    turnedNode,
    mark,
    axesAngle,
    applyInfluenceDefaults,
    setFromLoad,
    applyToLoad,
    createLoad,
  };
}
