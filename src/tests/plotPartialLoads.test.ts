import { describe, expect, it } from 'vitest';
import { Beam2D, DofID, LinearStaticSolver } from '@edubeam/fem';
import { resolveScene, resolveUnits, valueAt, type PlotLayer } from '@edubeam/plot';
import {
  buildEditorScene,
  chainDimensions,
  editorSceneOptions,
  readEditorModel,
  type EditorLook,
} from '@/utils/plotDrawing';
import { DEFAULT_DIAGRAM_STYLE } from '@/utils/diagramStyle';

const build = () => {
  const solver = new LinearStaticSolver();
  const d = solver.domain;
  d.createNode('1', [0, 0, 0], [DofID.Dx, DofID.Dz]);
  d.createNode('2', [6, 0, 0], [DofID.Dz]);
  d.createMaterial('m', { e: 210e9, g: 81e9, alpha: 1.2e-5, d: 7850 });
  d.createCrossSection('c', { a: 1e-2, iy: 1e-5, iz: 1e-5, dyz: 0, h: 0.2, k: 0.8, j: 1 });
  d.createBeam2D('b', ['1', '2'], 'm', 'c');
  return { solver, d, lc: solver.loadCases[0] };
};

const look: EditorLook = {
  units: resolveUnits(),
  numberFormat: new Intl.NumberFormat('en'),
  displacementText: String,
  fontSize: 14,
  resultsScalePx: 48,
  diagramStyle: { ...DEFAULT_DIAGRAM_STYLE },
  supportSize: 1,
  resultLabelMode: 'axis',
};
const LOADS = new Set<PlotLayer>(['loads']);
const scene = (solver: LinearStaticSolver) => {
  const items = buildEditorScene(readEditorModel(solver), editorSceneOptions(look, LOADS, 50));
  return { items, resolved: resolveScene(items, { s: 50, tx: 0, ty: 0 }, { fontSize: 14 }) };
};

describe('loads plot has no place for', () => {
  it('draws one over part of a member over that part, given either way round', () => {
    for (const [start, end, from, to] of [
      [1000, 4000, 1.5, 4],
      [4000, 1000, 4, 1.5],
    ]) {
      const { solver, lc } = build();
      lc.createBeamElementTrapezoidalEdgeLoad('b', [0, start], [0, end], true, from, to);
      solver.solve();

      const { items, resolved } = scene(solver);
      const xs = items
        .filter((i) => i.kind === 'path' && i.entity === 'elementLoad:0')
        .flatMap((i) => (i.kind === 'path' ? i.segments.flatMap((s) => ('p' in s ? [s.p.x] : [])) : []));
      expect(Math.min(...xs)).toBeCloseTo(1.5, 6);
      expect(Math.max(...xs)).toBeCloseTo(4, 6);
      // the larger end is the one further along, either way
      const at = (text: string) => resolved.texts.find((t) => t.text === text)!.x;
      expect(at('4')).toBeGreaterThan(at('1'));
    }
  });

  it('stands them clear of the loads already there', () => {
    const { solver, lc } = build();
    lc.createBeamElementUniformEdgeLoad('b', [0, 2000], true);
    lc.createBeamElementTrapezoidalEdgeLoad('b', [0, 1000], [0, 4000], true, 1, 3);
    lc.createBeamElementTrapezoidalEdgeLoad('b', [0, 1000], [0, 1000], true, 4, 5);
    lc.createBeamElementTrapezoidalEdgeLoad('b', [0, 1000], [0, 1000], true, 2, 4.5);
    lc.createBeamElementUniformEdgeLoad('b', [0, 2000], true).active = false;
    solver.solve();

    const { items } = scene(solver);
    // How near the member each comes, and how far it reaches, px above it
    const reach = (i: number) => {
      const ys = items.flatMap((item) =>
        item.kind === 'path' && item.entity === `elementLoad:${i}`
          ? item.segments.flatMap((s) => ('p' in s ? [-s.p.dy] : []))
          : []
      );
      return [Math.min(...ys), Math.max(...ys)];
    };
    expect(reach(0)[0]).toBeLessThan(10);
    // over the full one, side by side
    for (const i of [1, 2]) expect(reach(i)[0]).toBeGreaterThanOrEqual(reach(0)[1]);
    expect(reach(1)[0]).toBe(reach(2)[0]);
    // over both, and the one switched off over them all
    expect(reach(3)[0]).toBeGreaterThanOrEqual(reach(1)[1]);
    expect(reach(4)[0]).toBeGreaterThanOrEqual(reach(3)[1]);
    expect(items.some((item) => item.entity === 'other')).toBe(false);
  });

  it('gives where it starts and ends among the sizes, unless it is switched off', () => {
    const { solver, lc } = build();
    lc.createBeamElementTrapezoidalEdgeLoad('b', [0, 1000], [0, 1000], true, 1.5, 4);
    lc.createBeamElementTrapezoidalEdgeLoad('b', [0, 1000], [0, 1000], true, 2, 5).active = false;
    lc.createBeamElementUniformEdgeLoad('b', [0, 2000], true).active = false;
    solver.solve();

    const fit = { s: 50, tx: 0, ty: 0, width: 400, height: 200 };
    const { markup } = chainDimensions(readEditorModel(solver), fit, look);
    expect([...markup.matchAll(/>([\d.]+) m</g)].map((m) => m[1])).toEqual(['1.5', '2.5', '2', '6']);
  });

  it('reads the results the solver has, broken where the load ends', () => {
    const { solver, d, lc } = build();
    lc.createBeamElementTrapezoidalEdgeLoad('b', [0, 1000], [0, 4000], true, 1.5, 4);
    solver.solve();

    const r = readEditorModel(solver).results!.members.b;
    const el = d.getElement('b') as Beam2D;
    expect(r.M).toHaveLength(3);
    for (const x of [0.4, 1.4, 1.6, 2.7, 3.9, 4.1, 5.5]) {
      expect(valueAt(r.M, x)).toBeCloseTo(el.computeBendingMomentAt(lc, x), 4);
      expect(valueAt(r.V, x)).toBeCloseTo(el.computeShearForceAt(lc, x), 4);
      expect(valueAt(r.w, x)).toBeCloseTo(el.computeLocalDeflAt(lc, x).w, 10);
    }
  });

  it('draws a load that is switched off faintly, as itself, and the others as before', () => {
    const { solver, lc } = build();
    lc.createBeamElementUniformEdgeLoad('b', [0, 2000], true);
    lc.createBeamConcentratedLoad('b', [0, 5000, 0, 2], true).active = false;
    lc.createNodalLoad('2', { [DofID.Dx]: 3000 }).active = false;
    solver.solve();

    const model = readEditorModel(solver);
    expect(model.loads.map((l) => l.source)).toEqual(['elementLoad:0']);
    const { items } = scene(solver);
    for (const entity of ['elementLoad:1', 'nodalLoad:0']) {
      const own = items.filter((i) => i.entity === entity && i.kind === 'path');
      expect(own.length).toBeGreaterThan(0);
      for (const item of own) expect(item.kind === 'path' && item.opacity).toBe(0.3);
    }
    expect(items.some((i) => i.entity === 'elementLoad:0' && i.kind === 'path' && i.opacity === 0.3)).toBe(false);
  });

  it('leaves them out with the rest of the loads', () => {
    const { solver, lc } = build();
    lc.createBeamElementTrapezoidalEdgeLoad('b', [0, 1000], [0, 4000], true, 1, 4);
    solver.solve();
    const items = buildEditorScene(
      readEditorModel(solver),
      editorSceneOptions(look, new Set<PlotLayer>(['members']), 50)
    );
    expect(items.some((i) => i.group === 'loads')).toBe(false);
  });
});
