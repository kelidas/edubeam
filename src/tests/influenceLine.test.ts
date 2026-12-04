import { describe, expect, it } from 'vitest';
import { Beam2D, DofID, LinearStaticSolver, type LoadCase } from '@edubeam/fem';
import {
  influenceAt,
  influenceDirection,
  influenceOf,
  influenceScales,
  labelPositions,
  type InfluenceSource,
} from '@/utils/influenceLine';
import { DEFAULT_DIAGRAM_STYLE } from '@/utils/diagramStyle';

const influenceSource = (lc: LoadCase) => {
  const { lines, problem } = influenceOf(lc);
  return problem ?? [...lines.values()][0];
};

const S = 0.7;

/** A statically indeterminate frame: a column, an inclined beam, a level one, a turned support. */
const frame = () => {
  const solver = new LinearStaticSolver();
  const d = solver.domain;
  d.createNode('1', [0, 0, 4], [DofID.Dx, DofID.Dz, DofID.Ry]);
  d.createNode('2', [0, 0, 0], []);
  d.createNode('3', [4, 0, -2], []);
  d.createNode('4', [9, 0, -2], [DofID.Dz]);
  // drawn right to left, so its own axes point the other way round
  d.createNode('5', [12, 0, -2], [DofID.Dx, DofID.Dz]);
  d.nodes.get('4')!.updateLcs({ locx: [S, 0, Math.sqrt(1 - S * S)], locy: [0, 1, 0] });
  d.createMaterial('m', { e: 30e6, g: 12e6, alpha: 1e-5, d: 0 });
  d.createCrossSection('c', { a: 0.2, iy: 0.02, iz: 0.02, dyz: 0, h: 1, k: 0.8, j: 1 });
  d.createBeam2D('a', ['1', '2'], 'm', 'c');
  d.createBeam2D('b', ['2', '3'], 'm', 'c');
  d.createBeam2D('c', ['3', '4'], 'm', 'c');
  d.createBeam2D('d', ['5', '4'], 'm', 'c', [false, true]);
  return solver;
};

const line = (solver: LinearStaticSolver, impose: (lc: LoadCase) => void) => {
  const lc = solver.loadCases[0];
  impose(lc);
  solver.solve();
  const source = influenceSource(lc) as InfluenceSource;
  expect(source).toBeTypeOf('object');
  return (label: string, x: number) =>
    influenceAt(solver.domain.getElement(label) as Beam2D, solver.loadCases[0], source, x);
};

/** What the quantity really is under a unit force, moved to each of these places in turn. */
const places: [string, number][] = ['a', 'b', 'c', 'd'].flatMap((l) =>
  [0.3, 1.1, 2.2, 2.9].map((x) => [l, x] as never)
);

const compare = (impose: (lc: LoadCase) => void, read: (solver: LinearStaticSolver, lc: LoadCase) => number) => {
  const eta = line(frame(), impose);
  let largest = 0;
  for (const [label, x] of places) {
    const loaded = frame();
    loaded.loadCases[0].createBeamConcentratedLoad(label, [0, 1, 0, x], false);
    loaded.solve();
    const real = read(loaded, loaded.loadCases[0]);
    largest = Math.max(largest, Math.abs(real));
    expect(eta(label, x), `${label} at ${x}`).toBeCloseTo(real, 6);
  }
  // a line of zeros would agree with anything
  expect(largest).toBeGreaterThan(0.01);
};

const at = (label: string, x: number) => (solver: LinearStaticSolver, lc: LoadCase) => {
  const el = solver.domain.getElement(label) as Beam2D;
  return {
    N: el.computeNormalForceAt(lc, x),
    V: el.computeShearForceAt(lc, x),
    M: el.computeBendingMomentAt(lc, x),
  };
};

const reaction = (solver: LinearStaticSolver, lc: LoadCase, label: string, dof: DofID) => {
  const r = solver.domain.nodes.get(label)!.getReactions(lc, !solver.domain.nodes.get(label)!.hasLcs());
  const values = r.values as unknown as { get?: (i: number[]) => number } & number[];
  const i = r.dofs.indexOf(dof);
  return values.get ? values.get([i]) : values[i];
};

describe('an influence ordinate is the quantity itself under a unit force', () => {
  for (const label of ['a', 'b', 'c', 'd']) {
    for (const size of [1, -2, 1e-3]) {
      it(`internal forces in ${label}, imposed ${size}`, () => {
        compare(
          (lc) => lc.createBeamConcentratedDeformation(label, [size, 0, 0, 1.7], true),
          (s, lc) => at(label, 1.7)(s, lc).N
        );
        compare(
          (lc) => lc.createBeamConcentratedDeformation(label, [0, size, 0, 1.7], true),
          (s, lc) => at(label, 1.7)(s, lc).V
        );
        compare(
          (lc) => lc.createBeamConcentratedDeformation(label, [0, 0, size, 1.7], true),
          (s, lc) => at(label, 1.7)(s, lc).M
        );
      });
    }
  }

  for (const size of [1, -0.01]) {
    it(`reactions, settled by ${size}`, () => {
      const settle = (node: string, dof: DofID) => (lc: LoadCase) =>
        lc.createPrescribedDisplacement(node, { [dof]: size } as never);
      // positive upwards, whichever way the settlement was entered
      compare(settle('1', DofID.Dz), (s, lc) => -reaction(s, lc, '1', DofID.Dz));
      compare(settle('1', DofID.Dx), (s, lc) => reaction(s, lc, '1', DofID.Dx));
      // the moment in the column at its foot, where the column starts
      compare(settle('1', DofID.Ry), (s, lc) => at('a', 0)(s, lc).M);
      compare(settle('5', DofID.Dz), (s, lc) => -reaction(s, lc, '5', DofID.Dz));
      // turned: its own axis points down, so positive is against it
      compare(settle('4', DofID.Dz), (s, lc) => -reaction(s, lc, '4', DofID.Dz));
    });
  }
});

describe('a clamp’s moment', () => {
  /** A propped cantilever, clamped at one end, its member drawn either way round */
  const propped = (clamp: '1' | '2', ends: [string, string], impose: (lc: LoadCase) => void) => {
    const solver = new LinearStaticSolver();
    const d = solver.domain;
    d.createNode('1', [0, 0, 0], clamp === '1' ? [DofID.Dx, DofID.Dz, DofID.Ry] : [DofID.Dz]);
    d.createNode('2', [6, 0, 0], clamp === '2' ? [DofID.Dx, DofID.Dz, DofID.Ry] : [DofID.Dx, DofID.Dz]);
    d.createMaterial('m', { e: 30e6, g: 12e6, alpha: 1e-5, d: 0 });
    d.createCrossSection('c', { a: 0.2, iy: 0.02, iz: 0.02, dyz: 0, h: 1, k: 1e32, j: 1 });
    d.createBeam2D('b', ends, 'm', 'c');
    const eta = line(solver, impose);
    return (x: number) => eta('b', ends[0] === '1' ? x : 6 - x);
  };

  for (const clamp of ['1', '2'] as const) {
    for (const ends of [
      ['1', '2'],
      ['2', '1'],
    ] as [string, string][]) {
      it(`is the moment in the member there, clamped at ${clamp}, drawn ${ends.join(' to ')}`, () => {
        const reaction = propped(clamp, ends, (lc) =>
          lc.createPrescribedDisplacement(clamp, { [DofID.Ry]: 1 } as never)
        );
        // a release right by the clamp, turned the way the member's own moment is drawn
        const near = clamp === ends[0] ? 1e-4 : 6 - 1e-4;
        const sagging = ends[0] === '1' ? 1 : -1;
        const moment = propped(clamp, ends, (lc) => lc.createBeamConcentratedDeformation('b', [0, 0, 1, near], true));
        for (const x of [0.5, 2, 3, 4.5]) {
          // the clamp holds a hogging moment, whichever end it is at
          expect(reaction(x)).toBeLessThan(0);
          expect(reaction(x)).toBeCloseTo(sagging * moment(x), 3);
        }
      });
    }
  }
});

describe('a simple beam', () => {
  const beam = () => {
    const solver = new LinearStaticSolver();
    const d = solver.domain;
    d.createNode('1', [0, 0, 0], [DofID.Dx, DofID.Dz]);
    d.createNode('2', [8, 0, 0], [DofID.Dz]);
    d.createMaterial('m', { e: 30e6, g: 12e6, alpha: 1e-5, d: 0 });
    d.createCrossSection('c', { a: 0.2, iy: 0.02, iz: 0.02, dyz: 0, h: 1, k: 1e32, j: 1 });
    d.createBeam2D('b', ['1', '2'], 'm', 'c');
    return solver;
  };
  const labels = (impose: (lc: LoadCase) => void) => {
    const solver = beam();
    const eta = line(solver, impose);
    const lc = solver.loadCases[0];
    const el = solver.domain.getElement('b') as Beam2D;
    return labelPositions(el, lc, influenceSource(lc) as InfluenceSource).map((x) => [x, eta('b', x)]);
  };

  it('is labelled at its ends, the peak of M and both sides of the jump of V', () => {
    const m = labels((lc) => lc.createBeamConcentratedDeformation('b', [0, 0, 1, 2], true));
    expect(m.map(([x]) => Math.round(x * 1e4) / 1e4)).toEqual([0, 2, 8]);
    expect(m[1][1]).toBeCloseTo(1.5, 5);

    const v = labels((lc) => lc.createBeamConcentratedDeformation('b', [0, 1, 0, 2], true));
    expect(v).toHaveLength(4);
    expect(v[1][1]).toBeCloseTo(-0.25, 5);
    expect(v[2][1]).toBeCloseTo(0.75, 5);
  });

  it('has a scale of its own, from its largest ordinate', () => {
    const solver = beam();
    line(solver, (lc) => lc.createPrescribedDisplacement('1', { [DofID.Dz]: 0.02 } as never));
    const lc = solver.loadCases[0];
    const el = solver.domain.getElement('b') as Beam2D;
    expect(influenceScales([el], lc, influenceOf(lc))).toEqual({ length: 0, plain: expect.closeTo(1, 6) });
  });

  it('is of nothing without a movement, and of no one thing with two', () => {
    const solver = beam();
    const lc = solver.loadCases[0];
    expect(influenceSource(lc)).toBe('none');
    const first = lc.createBeamConcentratedDeformation('b', [0, 0, 1, 2], true);
    lc.createPrescribedDisplacement('1', { [DofID.Dz]: 1 } as never);
    expect(influenceSource(lc)).toBe('several');
    first.active = false;
    expect(influenceSource(lc)).toMatchObject({ quantity: 'R' });
    first.active = true;
    lc.prescribedBC[0].active = false;
    expect(influenceSource(lc)).toMatchObject({ quantity: 'M' });
    first.values = [0.1, 0, 1, 2];
    expect(influenceSource(lc)).toBe('several');
  });

  it('has one line for each structure that stands apart', () => {
    const solver = beam();
    const d = solver.domain;
    // a copy of it, below, half as long
    d.createNode('3', [0, 0, 5], [DofID.Dx, DofID.Dz]);
    d.createNode('4', [4, 0, 5], [DofID.Dz]);
    d.createBeam2D('copy', ['3', '4'], 'm', 'c');
    // and one with nothing imposed on it
    d.createNode('5', [0, 0, 9], [DofID.Dx, DofID.Dz]);
    d.createNode('6', [4, 0, 9], [DofID.Dz]);
    d.createBeam2D('plain', ['5', '6'], 'm', 'c');
    const lc = solver.loadCases[0];
    lc.createBeamConcentratedDeformation('b', [0, 0, 1, 4], true);
    const second = lc.createBeamConcentratedDeformation('copy', [0, 0, 2, 2], true);
    solver.solve();

    const influence = influenceOf(lc);
    expect(influence.problem).toBeNull();
    expect([...influence.lines.keys()]).toEqual(['b', 'copy']);
    const eta = (label: string, x: number) =>
      influenceAt(d.getElement(label) as Beam2D, lc, influence.lines.get(label)!, x);
    expect(eta('b', 4)).toBeCloseTo(2, 5);
    expect(eta('copy', 2)).toBeCloseTo(1, 5);
    // to one scale, so they can be compared
    expect(influenceScales([...d.elements.values()] as Beam2D[], lc, influence).length).toBeCloseTo(0.5, 5);

    // the other keeps its line when one has two movements
    lc.createBeamConcentratedDeformation('copy', [0, 0, 1, 1], true);
    expect([...influenceOf(lc).lines.keys()]).toEqual(['b']);
    expect(influenceOf(lc).problem).toBe('several');

    // joined, they are one structure
    second.active = false;
    d.createBeam2D('joint', ['2', '4'], 'm', 'c');
    expect(influenceOf(lc).lines.size).toBe(0);
  });

  it('is drawn upwards, a moment and a moment reaction downwards, as the diagrams are set', () => {
    const d = DEFAULT_DIAGRAM_STYLE;
    for (const ends of [
      ['1', '2'],
      ['2', '1'],
    ]) {
      const solver = beam();
      solver.domain.createBeam2D('b', ends as never, 'm', 'c');
      const el = solver.domain.getElement('b') as Beam2D;
      for (const q of ['N', 'V', 'R'] as const) expect(influenceDirection(el, q, d)[1]).toBe(-1);
      for (const q of ['M', 'RM'] as const) {
        expect(influenceDirection(el, q, d)[1]).toBe(1);
        expect(influenceDirection(el, q, { ...d, momentOnTensionSide: false })[1]).toBe(-1);
      }
      expect(influenceDirection(el, 'V', { ...d, shearOnDashedSide: true })[1]).toBe(1);
      expect(influenceDirection(el, 'R', { ...d, shearOnDashedSide: true })[1]).toBe(-1);
    }
  });
});
