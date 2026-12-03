import { describe, expect, it } from 'vitest';
import { Beam2D, DofID, LinearStaticSolver } from '@edubeam/fem';
import { elementEquilibrium } from '@/utils/elementEquilibrium';

/** Every kind of load there is, on an inclined element and a level one drawn right to left. */
const build = () => {
  const solver = new LinearStaticSolver();
  const d = solver.domain;
  d.createNode('1', [0, 0, 0], [DofID.Dx, DofID.Dz, DofID.Ry]);
  d.createNode('2', [3, 0, -4], []);
  d.createNode('3', [8, 0, -4], [DofID.Dx, DofID.Dz]);
  d.createMaterial('m', { e: 30e6, g: 12e6, alpha: 1e-5, d: 0 });
  d.createCrossSection('c', { a: 0.2, iy: 0.02, iz: 0.02, dyz: 0, h: 1, k: 0.8, j: 1 });
  d.createBeam2D('a', ['1', '2'], 'm', 'c');
  d.createBeam2D('b', ['3', '2'], 'm', 'c', [false, true]);
  const lc = solver.loadCases[0];
  for (const label of ['a', 'b']) {
    lc.createBeamElementUniformEdgeLoad(label, [1, 2], false);
    lc.createBeamElementTrapezoidalEdgeLoad(label, [0, 1], [2, 5], true);
    lc.createBeamElementTrapezoidalEdgeLoad(label, [1, 0], [0, 4], false, 1, 3);
    // given back to front, and one with no force left over at all
    lc.createBeamElementTrapezoidalEdgeLoad(label, [0, 3], [0, -1], true, 4, 2);
    lc.createBeamElementTrapezoidalEdgeLoad(label, [0, 3], [0, -3], true, 1, 4);
    lc.createBeamConcentratedLoad(label, [2, 3, 4, 1.5], false);
    lc.createBeamConcentratedDeformation(label, [0.01, 0.02, 0.03, 2], true);
    lc.createBeamTemperatureLoad(label, [10, 20, 0]);
  }
  solver.solve();
  return solver;
};

describe('the balance of an element', () => {
  for (const system of ['local', 'global'] as const) {
    for (const label of ['a', 'b']) {
      it(`adds up to nothing in ${system} axes for ${label}`, () => {
        const solver = build();
        const eq = elementEquilibrium(solver.domain.getElement(label) as Beam2D, solver.loadCases[0], system);
        expect(Math.max(...eq.ends.map((e) => Math.abs(e.fz)))).toBeGreaterThan(1);
        expect(eq.sum.fx).toBeCloseTo(0, 7);
        expect(eq.sum.fz).toBeCloseTo(0, 7);
        expect(eq.sum.m).toBeCloseTo(0, 7);
      });
    }
  }

  it('leaves out a load that is switched off', () => {
    const solver = build();
    const lc = solver.loadCases[0];
    for (const load of lc.elementLoadList) load.active = false;
    solver.solve();
    const eq = elementEquilibrium(solver.domain.getElement('a') as Beam2D, lc, 'global');
    expect(eq.loads).toEqual([]);
    expect(eq.sum.m).toBeCloseTo(0, 9);
  });
});
