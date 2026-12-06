import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { nextTick, ref } from 'vue';
import { DofID, type Beam2D, type BeamConcentratedDeformation } from '@edubeam/fem';
import { useProjectStore } from '@/store/project';
import { useViewerStore } from '@/store/viewer';
import { useElementLoadForm } from '@/components/dialogs/ElementLoadForm';
import { useNodalLoadForm } from '@/components/dialogs/NodalLoadForm';
import { axisConvention } from '@/utils/axisConvention';
import { applyNodeLcsAngle } from '@/utils/nodalLcs';
import { influenceAt, influenceDirection, unitSettlement } from '@/utils/influenceLine';

const build = async () => {
  const store = useProjectStore();
  const d = store.solver.domain;
  d.createMaterial('m', { e: 210e9, g: 81e9, alpha: 1.2e-5, d: 7850 });
  d.createCrossSection('cs', { a: 1e-2, iy: 1e-5, h: 0.2, k: 1e6 });
  d.createNode('1', [0, 0, 0], [DofID.Dx, DofID.Dz]);
  d.createNode('2', [6, 0, 0], [DofID.Dz]);
  d.createNode('3', [6, 0, 3], []);
  // drawn right to left, its axes the other way round
  d.createBeam2D('b', ['2', '1'], 'm', 'cs');
  useViewerStore().analysis = 'influence';
  await nextTick();
  return store;
};

/** The deflected shape lies over the line as it is drawn: where positive ordinates go, it goes */
const shapeIsLine = (store: Awaited<ReturnType<typeof build>>) => {
  store.solveNow();
  const el = store.solver.domain.getElement('b') as Beam2D;
  const source = store.influenceLine('b')!;
  const [, nz] = influenceDirection(el, source.quantity, useViewerStore().diagramStyle);
  for (const x of [0.5, 1.3, 2.9, 4.4]) {
    const w = el.computeGlobalDeflAt(store.loadCase, x).w;
    expect(w).toBeCloseTo(influenceAt(el, store.loadCase, source, x) * nz * Math.abs(source.divisor), 9);
  }
};

describe('what an influence line starts with', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    axisConvention.value = 'z-down';
  });

  for (const style of [{}, { shearOnDashedSide: true, momentOnTensionSide: false }]) {
    for (const quantity of ['V', 'M'] as const) {
      it(`a movement whose shape is the ${quantity} line as drawn, ${JSON.stringify(style)}`, async () => {
        const store = await build();
        Object.assign(useViewerStore().diagramStyle, style);
        const form = useElementLoadForm(ref('concentrated_deformation'), ref('b'));
        form.applyTypeDefaults();
        form.releaseFor(quantity);
        expect(form.released.value).toBe(quantity);
        form.createLoad(store.loadCase, 'b');
        shapeIsLine(store);
      });
    }
  }

  it('is a unit rotation until another is picked', async () => {
    const store = await build();
    const form = useElementLoadForm(ref('concentrated_deformation'), ref('b'));
    form.applyTypeDefaults();
    expect(form.released.value).toBe('M');
    const load = form.createLoad(store.loadCase, 'b') as BeamConcentratedDeformation;
    expect(load.values.slice(0, 3)).toEqual([0, 0, 1]);
  });

  it('is written against z down and along y up', async () => {
    await build();
    const form = useElementLoadForm(ref('concentrated_deformation'), ref('b'));
    form.releaseFor('V');
    expect(form.fz.value).toBe('-1');
    axisConvention.value = 'y-up';
    form.releaseFor('V');
    expect(form.fz.value).toBe('1');
  });

  it('is a support moved up', async () => {
    const store = await build();
    const form = useNodalLoadForm(ref('displacement'), ref('1'));
    form.applyInfluenceDefaults();
    expect(Number(form.fz.value)).toBe(-1);
    form.createLoad(store.loadCase, '1');
    shapeIsLine(store);
  });

  for (const momentOnTensionSide of [true, false]) {
    it(`is a clamp turned the way its moment reaction is drawn, the moment on the tension side ${momentOnTensionSide}`, async () => {
      const store = await build();
      Object.assign(useViewerStore().diagramStyle, { momentOnTensionSide });
      const node = store.solver.domain.nodes.get('1')!;
      node.bcs.add(DofID.Ry);
      const unit = unitSettlement(node, useViewerStore().diagramStyle, DofID.Ry)!;
      expect(unit.dof).toBe(DofID.Ry);
      store.loadCase.createPrescribedDisplacement('1', { [DofID.Ry]: unit.value });
      shapeIsLine(store);
      expect(store.influenceLine('b')?.quantity).toBe('RM');
    });
  }

  it('is the movement of the reaction picked, where the support holds that way', async () => {
    const store = await build();
    store.solver.domain.nodes.get('1')!.bcs.add(DofID.Ry);
    const form = useNodalLoadForm(ref('displacement'), ref('1'));
    form.applyInfluenceDefaults();
    expect(form.settled.value).toBe(DofID.Dz);
    for (const dof of [DofID.Dx, DofID.Ry, DofID.Dz]) {
      form.applyInfluenceDefaults(dof);
      expect(form.settled.value).toBe(dof);
    }
    // a roller does not hold along x: its vertical reaction instead
    const roller = useNodalLoadForm(ref('displacement'), ref('2'));
    roller.applyInfluenceDefaults(DofID.Dx);
    expect(roller.settled.value).toBe(DofID.Dz);
  });

  it('is a turned support moved up its own track', async () => {
    const store = await build();
    applyNodeLcsAngle(store.solver.domain.nodes.get('2')!, 30);
    const form = useNodalLoadForm(ref('displacement'), ref('2'));
    form.applyInfluenceDefaults();
    form.createLoad(store.loadCase, '2');
    shapeIsLine(store);
  });
});
