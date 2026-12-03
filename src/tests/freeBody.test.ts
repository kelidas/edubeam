import { describe, it, expect } from 'vitest';
import { Beam2D, DofID, LinearStaticSolver } from '@edubeam/fem';
import { elementEndForces, elementHinges, elementLoadShapes } from '@/utils/freeBody';

const solved = (build: (solver: LinearStaticSolver) => void) => {
  const solver = new LinearStaticSolver();
  solver.domain.createMaterial('m', { e: 210e9, g: 81e9, alpha: 1.2e-5, d: 7850 });
  solver.domain.createCrossSection('cs', { a: 1e-2, iy: 1e-5, h: 0.2, k: 1e32 });
  build(solver);
  solver.solve();

  return solver;
};

const beam = (solver: LinearStaticSolver, label: string, from: string, to: string) =>
  solver.domain.createBeam2D(label, [from, to], 'm', 'cs');

const element = (solver: LinearStaticSolver, label: string) => {
  const e = solver.domain.elements.get(label);
  if (!(e instanceof Beam2D)) throw new Error(`no element ${label}`);
  return e;
};

describe('free body: an element', () => {
  it('turns the local end forces into global ones by the element direction', () => {
    const solver = solved((s) => {
      s.domain.createNode('1', [0, 0, 0], [DofID.Dx, DofID.Dz]);
      s.domain.createNode('2', [3, 0, -4], [DofID.Dx, DofID.Dz]);
      beam(s, 'a', '1', '2');
      s.loadCases[0].createBeamElementUniformEdgeLoad('a', [0, 1000], false);
    });

    const local = elementEndForces(element(solver, 'a'), solver.loadCases[0], 'local');
    const global = elementEndForces(element(solver, 'a'), solver.loadCases[0], 'global');

    for (const end of [0, 1]) {
      expect(Math.hypot(global[end].fx, global[end].fz)).toBeCloseTo(Math.hypot(local[end].fx, local[end].fz), 6);
      expect(global[end].m).toBe(local[end].m);
    }
    // a vertical load on an inclined element: the two ends between them carry all of it, vertically
    expect(global[0].fx + global[1].fx).toBeCloseTo(0, 6);
    expect(global[0].fz + global[1].fz).toBeCloseTo(-5000, 6);
  });
});

describe('free body: the loads on an element', () => {
  it('splits them along its own axes or the global ones, and says where they sit', () => {
    const solver = solved((s) => {
      s.domain.createNode('1', [0, 0, 0], [DofID.Dx, DofID.Dz]);
      s.domain.createNode('2', [3, 0, -4], [DofID.Dx, DofID.Dz]);
      beam(s, 'a', '1', '2');
      s.loadCases[0].createBeamElementUniformEdgeLoad('a', [0, 1000], false);
      s.loadCases[0].createBeamConcentratedLoad('a', [0, 500, 0, 2], true);
      s.loadCases[0].createBeamTemperatureLoad('a', [10, 5, 0]);
    });
    const e = element(solver, 'a');

    const global = elementLoadShapes(e, solver.loadCases[0], 'global');
    const local = elementLoadShapes(e, solver.loadCases[0], 'local');

    // the temperature load pushes on nothing and is not drawn
    expect(global.map((shape) => shape.kind)).toEqual(['distributed', 'point']);

    const [udl, point] = global;
    if (udl.kind !== 'distributed' || point.kind !== 'point') throw new Error('unexpected shapes');
    expect([udl.from, udl.to]).toEqual([0, 5]);
    expect(udl.start).toEqual({ fx: 0, fz: 1000 });
    expect(point.at).toBe(2);

    // the same vertical intensity, seen along and across the element (a 3-4-5 triangle)
    const [localUdl] = local;
    if (localUdl.kind !== 'distributed') throw new Error('unexpected shape');
    expect(localUdl.start.fx).toBeCloseTo(-800, 6);
    expect(localUdl.start.fz).toBeCloseTo(600, 6);
  });

  it('knows which ends are released', () => {
    const solver = solved((s) => {
      s.domain.createNode('1', [0, 0, 0], [DofID.Dx, DofID.Dz, DofID.Ry]);
      s.domain.createNode('2', [4, 0, 0], [DofID.Dz]);
      s.domain.createBeam2D('a', ['1', '2'], 'm', 'cs', [false, true]);
    });

    expect(elementHinges(element(solver, 'a'))).toEqual([false, true]);
  });
});
