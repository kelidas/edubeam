import { describe, it, expect } from 'vitest';
import { Beam2D, DofID, LinearStaticSolver } from '@edubeam/fem';
import { deserializeModel, serializeModel } from '@/utils/serializeModel';
import { splitBeamAtNode } from '@/utils/splitBeam';
import { plotReadsLoads } from '@/utils/plotDrawing';

/** Where the loads this fork adds meet what upstream does with loads. */
const build = () => {
  const solver = new LinearStaticSolver();
  const d = solver.domain;
  d.createNode('1', [0, 0, 0], [DofID.Dx, DofID.Dz, DofID.Ry]);
  d.createNode('2', [6, 0, 0], [DofID.Dx, DofID.Dz]);
  d.createMaterial('m', { e: 30e6, g: 2e6, alpha: 1e-5, d: 0 });
  d.createCrossSection('c', { a: 0.2, iy: 0.02, iz: 0.02, dyz: 0, h: 1, k: 0.5, j: 1 });
  d.createBeam2D('b', ['1', '2'], 'm', 'c');
  return solver;
};

describe('a member split in two', () => {
  const w = (solver: LinearStaticSolver, label: string, x: number) =>
    (solver.domain.getElement(label) as Beam2D).computeGlobalDeflAt(solver.loadCases[0], x).w;

  it('deflects as before under what reaches over the split, and what sits past it', () => {
    const solver = build();
    const lc = solver.loadCases[0];
    const ramp = lc.createBeamElementTrapezoidalEdgeLoad('b', [0, 5], [0, 20], true, 1.5, 4);
    ramp.label = 'q';
    lc.createBeamElementTrapezoidalEdgeLoad('b', [0, 7], [0, 2], true, 5, 4.5);
    lc.createBeamConcentratedDeformation('b', [0, 0.01, 0.02, 4.2], true);
    const off = lc.createBeamElementUniformEdgeLoad('b', [0, 100], true);
    off.active = false;
    solver.solve();
    const before = [1, 2, 3.2, 4.1, 4.6, 5.5].map((x) => w(solver, 'b', x));

    solver.domain.createNode('3', [2.5, 0, 0]);
    splitBeamAtNode(solver, solver.domain.getElement('b') as Beam2D, '3');
    solver.codeNumberGenerated = false;
    solver.solve();

    [1, 2, 3.2, 4.1, 4.6, 5.5].forEach((x, i) =>
      expect(x < 2.5 ? w(solver, 'ba', x) : w(solver, 'bb', x - 2.5)).toBeCloseTo(before[i], 9)
    );
    expect(lc.elementLoadList.filter((l) => l.label === 'q')).toHaveLength(2);
    expect(lc.elementLoadList.filter((l) => !l.active)).toHaveLength(2);
  });
});

describe('a nodal load in a shared model', () => {
  const roundTrip = (lcs: boolean, active: boolean, label: string) => {
    const solver = build();
    const load = solver.loadCases[0].createNodalLoad('2', { [DofID.Dx]: 1, [DofID.Dz]: 2 }, lcs);
    load.active = active;
    load.label = label;
    const restored = new LinearStaticSolver();
    deserializeModel(serializeModel(solver, []), restored, []);
    const read = restored.loadCases[0].nodalLoadList[0];
    return [read.lcs, read.active, read.label];
  };

  it('keeps its axes, its switch and its name, whichever of them it has', () => {
    for (const lcs of [true, false])
      for (const active of [true, false])
        for (const label of ['', 'F']) expect(roundTrip(lcs, active, label)).toEqual([lcs, active, label]);
  });

  it('is read from an older link of ours, its switch where the axes now are', () => {
    const solver = build();
    solver.loadCases[0].createNodalLoad('2', { [DofID.Dz]: 2 });
    const bytes = Uint8Array.from(atob(serializeModel(solver, [])), (c) => c.charCodeAt(0));
    const parsed = JSON.parse(new TextDecoder().decode(bytes));
    parsed.nl[0] = [...parsed.nl[0].slice(0, 2), { off: 1, name: 'P' }];
    const restored = new LinearStaticSolver();
    deserializeModel(btoa(JSON.stringify(parsed)), restored, []);
    const read = restored.loadCases[0].nodalLoadList[0];
    expect([read.lcs, read.active, read.label]).toEqual([false, false, 'P']);
  });
});

describe('what the plot drawing is trusted with', () => {
  it('is the loads it knows, all of them on', () => {
    const solver = build();
    const lc = solver.loadCases[0];
    const load = lc.createBeamElementTrapezoidalEdgeLoad('b', [0, 1], [0, 2], true);
    expect(plotReadsLoads(lc)).toBe(true);
    load.active = false;
    expect(plotReadsLoads(lc)).toBe(false);
    load.active = true;
    load.from = 1;
    expect(plotReadsLoads(lc)).toBe(false);
    load.from = undefined;
    lc.createBeamConcentratedDeformation('b', [0, 0, 1, 2], true);
    expect(plotReadsLoads(lc)).toBe(false);
  });
});
