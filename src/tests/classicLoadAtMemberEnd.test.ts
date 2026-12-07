import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import { DofID, LinearStaticSolver, type Beam2D } from '@edubeam/fem';
import SVGElement from '@/components/svg/Element.vue';

/** A frame: a clamp, a corner and a pin below it, with a moment on the beam at its end, `at` */
const frame = (at: number) => {
  const solver = new LinearStaticSolver();
  const d = solver.domain;
  d.createNode('1', [0, 0, 0], [DofID.Dx, DofID.Dz, DofID.Ry]);
  d.createNode('2', [10, 0, 0], []);
  d.createNode('3', [10, 0, 3.6], [DofID.Dx, DofID.Dz]);
  d.createMaterial('m', { e: 210e9, g: 81e9, alpha: 1.2e-5, d: 7850 });
  d.createCrossSection('c', { a: 1e-2, iy: 1e-5, iz: 1e-5, dyz: 0, h: 0.2, k: 1e32, j: 1 });
  d.createBeam2D('1', ['1', '2'], 'm', 'c');
  d.createBeam2D('2', ['2', '3'], 'm', 'c');
  solver.loadCases[0].createBeamConcentratedLoad('1', [0, 5000, 9000, at], false);
  solver.solve();
  return { solver, element: d.getElement('1') as Beam2D };
};

const drawn = (at: number) => {
  const { solver, element } = frame(at);
  const wrapper = mount(SVGElement, {
    props: {
      element,
      scale: 50,
      showDeformedShape: false,
      showNormalForce: false,
      showShearForce: true,
      showBendingMoment: true,
      showLabel: false,
      convertForce: (f: number) => f / 1e3,
      convertMoment: (m: number) => m / 1e3,
      loadCase: solver.loadCases[0],
      deformedShapeMultiplier: 1,
      normalForceMultiplier: 1,
      shearForceMultiplier: 1e-4,
      bendingMomentMultiplier: 1e-4,
      numberFormat: new Intl.NumberFormat('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    },
  });
  const texts = (group: string) => [...new Set(wrapper.findAll(`g.${group} text`).map((t) => t.text()))];
  return { moments: texts('moment'), shears: texts('shear'), element, solver };
};

describe('a point load at the very end of a member, drawn the classic way', () => {
  it('reads the member from inside, as the new drawing does: no step to the value past the load', () => {
    const { moments, shears, element, solver } = drawn(10);
    const lc = solver.loadCases[0];
    const write = (v: number) => (v / 1e3).toFixed(2);
    expect(moments).toContain(write(element.computeBendingMomentAt(lc, 10 - 1e-7)));
    // past the load: the corner's other member, not this one
    expect(moments).not.toContain(write(element.computeBendingMomentAt(lc, 10)));
    expect(shears).toContain(write(element.computeShearForceAt(lc, 10 - 1e-7)));
    expect(shears).not.toContain(write(element.computeShearForceAt(lc, 10)));
  });

  it('still steps at one inside the member', () => {
    const { moments, element, solver } = drawn(5);
    const lc = solver.loadCases[0];
    const write = (v: number) => (v / 1e3).toFixed(2);
    expect(moments).toContain(write(element.computeBendingMomentAt(lc, 5 - 1e-7)));
    expect(moments).toContain(write(element.computeBendingMomentAt(lc, 5 + 1e-7)));
  });
});
