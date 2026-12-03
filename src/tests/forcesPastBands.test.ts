import { describe, expect, it } from 'vitest';
import { DofID, LinearStaticSolver, type LoadCase } from '@edubeam/fem';
import { resolveUnits, type PlotLayer, type SceneItem } from '@edubeam/plot';
import {
  FORCE_LINE,
  buildEditorScene,
  editorSceneOptions,
  readEditorModel,
  type EditorLook,
} from '@/utils/plotDrawing';
import { DEFAULT_DIAGRAM_STYLE } from '@/utils/diagramStyle';
import { reachAlong, standsOut } from '@/utils/loadReach';

const look: EditorLook = {
  units: resolveUnits(),
  numberFormat: new Intl.NumberFormat('en'),
  displacementText: String,
  fontSize: 14,
  resultsScalePx: 48,
  diagramStyle: DEFAULT_DIAGRAM_STYLE,
  supportSize: 1,
  resultLabelMode: 'axis',
};

/** The loads' items on a level 6 m beam, and where a load's arrowhead is, px below the beam */
const draw = (load: (lc: LoadCase) => void, hoverLines = false) => {
  const solver = new LinearStaticSolver();
  const { domain } = solver;
  domain.createMaterial('m', { e: 210e9, g: 81e9, alpha: 1.2e-5, d: 7850 });
  domain.createCrossSection('cs', { a: 1e-2, iy: 1e-5, h: 0.2, k: 1e32 });
  domain.createNode('a', [0, 0, 0], [DofID.Dx, DofID.Dz]);
  domain.createNode('b', [6, 0, 0], [DofID.Dz]);
  domain.createBeam2D('1', ['a', 'b'], 'm', 'cs');
  load(solver.loadCases[0]);
  solver.solve();
  const items = buildEditorScene(
    readEditorModel(solver),
    editorSceneOptions(look, new Set<PlotLayer>(['members', 'loads']), 50),
    hoverLines
  );
  const tip = (entity: string): number => {
    const ys = items.flatMap((item: SceneItem) => {
      if (item.entity !== entity || item.kind !== 'path' || item.segments.length < 3 || item.hitArea) return [];
      const [first] = item.segments;
      return first.op === 'M' && item.fill === 'tone' ? [first.p.dy] : [];
    });
    expect(ys).toHaveLength(1);
    return ys[0];
  };
  return { items, tip };
};

describe('a force among distributed loads', () => {
  it('is at its member with none over it', () => {
    const { tip } = draw((lc) => lc.createBeamConcentratedLoad('1', [0, 8000, 0, 2.5], true));
    expect(tip('elementLoad:0')).toBeGreaterThan(-6);
  });

  it('stands on the one over it, at a node as on the member', () => {
    const { tip } = draw((lc) => {
      lc.createBeamConcentratedLoad('1', [0, 8000, 0, 2.5], true);
      lc.createBeamElementUniformEdgeLoad('1', [0, 5000], true);
      lc.createNodalLoad('a', { [DofID.Dz]: 7000 });
    });
    expect(tip('elementLoad:0')).toBeLessThan(-20);
    expect(tip('nodalLoad:0')).toBeLessThan(-20);
  });

  it('stays at its member on the side without one, and beside one over another part', () => {
    const { tip } = draw((lc) => {
      lc.createBeamConcentratedLoad('1', [0, -8000, 0, 2.5], true);
      lc.createBeamElementUniformEdgeLoad('1', [0, 5000], true);
    });
    expect(tip('elementLoad:0')).toBeLessThan(6);

    const beside = draw((lc) => {
      lc.createBeamConcentratedLoad('1', [0, 8000, 0, 1], true);
      lc.createBeamElementTrapezoidalEdgeLoad('1', [0, 5000], [0, 5000], true, 3, 5);
    });
    expect(beside.tip('elementLoad:0')).toBeGreaterThan(-6);
  });

  it('stands on one over part of the member, and on both where two are', () => {
    const one = draw((lc) => {
      lc.createBeamConcentratedLoad('1', [0, 8000, 0, 4], true);
      lc.createBeamElementTrapezoidalEdgeLoad('1', [0, 5000], [0, 5000], true, 3, 5);
    });
    const two = draw((lc) => {
      lc.createBeamConcentratedLoad('1', [0, 8000, 0, 4], true);
      lc.createBeamElementTrapezoidalEdgeLoad('1', [0, 5000], [0, 5000], true, 3, 5);
      lc.createBeamElementUniformEdgeLoad('1', [0, 5000], true);
    });
    expect(one.tip('elementLoad:0')).toBeLessThan(-20);
    expect(two.tip('elementLoad:0')).toBeLessThan(one.tip('elementLoad:0') - 20);
  });

  it('is not put past one only its slant would meet', () => {
    const { tip } = draw((lc) => {
      lc.createNodalLoad('b', { [DofID.Dx]: 5000, [DofID.Dz]: 5000 });
      lc.createBeamElementTrapezoidalEdgeLoad('1', [0, 5000], [0, 5000], true, 1, 5.9);
    });
    expect(tip('nodalLoad:0')).toBeGreaterThan(-6);
  });

  it('leaves the moment of the same nodal load, and a switched-off force goes with the rest', () => {
    const { items, tip } = draw((lc) => {
      lc.createNodalLoad('a', { [DofID.Dz]: 7000, [DofID.Ry]: 3000 });
      lc.createBeamElementUniformEdgeLoad('1', [0, 5000], true);
      lc.createBeamConcentratedLoad('1', [0, 8000, 0, 4], true).active = false;
    });
    const rings = items.filter(
      (item) => item.entity === 'nodalLoad:0' && item.kind === 'path' && item.segments.some((s) => s.op === 'A')
    );
    expect(rings).toHaveLength(1);
    expect(tip('elementLoad:1')).toBeLessThan(-20);
  });
});

describe('where a force put past a band acts', () => {
  const marks = (items: readonly SceneItem[], entity: string) => ({
    dots: items.filter((item) => item.entity === entity && item.kind === 'circle').length,
    lines: items.flatMap((item) => (item.entity === entity && item.kind === 'path' && item.dash ? [item.group] : [])),
  });
  const across = (lc: LoadCase) => {
    lc.createBeamConcentratedLoad('1', [0, 8000, 0, 2.5], true);
    lc.createBeamElementUniformEdgeLoad('1', [0, 5000], true);
  };
  const slanting = (lc: LoadCase) => {
    lc.createBeamConcentratedLoad('1', [5000, 8000, 0, 2.5], true);
    lc.createBeamElementUniformEdgeLoad('1', [0, 5000], true);
    lc.createNodalLoad('a', { [DofID.Dx]: -5000, [DofID.Dz]: 7000 });
  };

  it('is a dot, with a line to a slanting one, and at a node the line alone', () => {
    expect(marks(draw(across).items, 'elementLoad:0')).toEqual({ dots: 1, lines: [] });
    expect(marks(draw(slanting).items, 'elementLoad:0')).toEqual({ dots: 1, lines: ['loads'] });
    expect(marks(draw(slanting).items, 'nodalLoad:0')).toEqual({ dots: 0, lines: ['loads'] });
  });

  it('has a line of its own group where the caller shows it on hover', () => {
    expect(marks(draw(across, true).items, 'elementLoad:0')).toEqual({ dots: 1, lines: [FORCE_LINE] });
  });

  it('is unmarked for a force that is not moved', () => {
    const { items } = draw((lc) => lc.createBeamConcentratedLoad('1', [5000, 8000, 0, 2.5], true), true);
    expect(marks(items, 'elementLoad:0')).toEqual({ dots: 0, lines: [] });
  });
});

describe('reach', () => {
  const square = [
    { x: -10, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: -30 },
    { x: -10, y: -30 },
  ];

  it('is to the far edge, and nothing beside it or behind', () => {
    expect(reachAlong({ x: 0, y: 0 }, { x: 0, y: -1 }, [square])).toBeCloseTo(30);
    expect(reachAlong({ x: 10, y: 0 }, { x: 0, y: -1 }, [square])).toBeCloseTo(30);
    expect(reachAlong({ x: 20, y: 0 }, { x: 0, y: -1 }, [square])).toBe(0);
    expect(reachAlong({ x: 0, y: 0 }, { x: 0, y: 1 }, [square])).toBe(0);
  });

  it('is asked only of a force across its member', () => {
    expect(standsOut({ x: 0, y: -1 }, { x: 1, y: 0 })).toBe(true);
    expect(standsOut({ x: -1, y: 0 }, { x: 1, y: 0 })).toBe(false);
  });
});
