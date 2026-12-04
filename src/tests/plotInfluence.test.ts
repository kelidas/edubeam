import { describe, expect, it } from 'vitest';
import { Beam2D, DofID, LinearStaticSolver, type LoadCase } from '@edubeam/fem';
import { readMember, resolveScene, resolveUnits, type SceneItem } from '@edubeam/plot';
import { influenceDirection, influenceOf, influenceScales } from '@/utils/influenceLine';
import { influenceAnchors, influenceItems, influenceReadings } from '@/utils/plotInfluence';
import { readEditorModel, type EditorLook } from '@/utils/plotDrawing';
import { DEFAULT_DIAGRAM_STYLE } from '@/utils/diagramStyle';

const build = (impose: (lc: LoadCase) => void) => {
  const solver = new LinearStaticSolver();
  const d = solver.domain;
  d.createNode('1', [0, 0, 0], [DofID.Dx, DofID.Dz]);
  d.createNode('2', [5, 0, 0], [DofID.Dz]);
  d.createNode('3', [10, 0, 0], [DofID.Dz]);
  d.createMaterial('m', { e: 210e9, g: 81e9, alpha: 1.2e-5, d: 7850 });
  d.createCrossSection('c', { a: 1e-2, iy: 1e-5, iz: 1e-5, dyz: 0, h: 0.2, k: 1e32, j: 1 });
  d.createBeam2D('1', ['1', '2'], 'm', 'c');
  // drawn right to left
  d.createBeam2D('2', ['3', '2'], 'm', 'c');
  const lc = solver.loadCases[0];
  impose(lc);
  solver.solve();

  const elements = [...d.elements.values()] as Beam2D[];
  const influence = influenceOf(lc);
  const scales = influenceScales(elements, lc, influence);
  return {
    solver,
    lc,
    elements,
    scene: {
      elements,
      loadCase: lc,
      influence,
      reach: { length: scales.length * 48, plain: scales.plain * 48 },
      convertLength: (v: number) => v,
    },
  };
};

const look: EditorLook = {
  units: resolveUnits(),
  numberFormat: new Intl.NumberFormat('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  displacementText: String,
  fontSize: 14,
  resultsScalePx: 48,
  diagramStyle: { ...DEFAULT_DIAGRAM_STYLE },
  supportSize: 1,
  resultLabelMode: 'axis',
};

/** Where the segments of a path go, px from the member */
const pointsOf = (segments: Extract<SceneItem, { kind: 'path' }>['segments']) =>
  segments.flatMap((s) => ('p' in s ? [s.p.dy] : []));

const items = (impose: (lc: LoadCase) => void) => {
  const { solver, scene } = build(impose);
  const all = influenceItems(readEditorModel(solver, 'influence'), look, 50, scene);
  const texts = resolveScene(all, { s: 50, tx: 0, ty: 0 }, { fontSize: 14 }).texts.map((t) => t.text);
  return { all, texts, scene };
};

describe('influence lines drawn by plot', () => {
  it('hands a moment line over with its values, and draws it downwards on both elements', () => {
    const { all, texts } = items((lc) => lc.createBeamConcentratedDeformation('1', [0, 0, 1, 2], true));
    expect(texts).toContain('1.03');
    // up the second span, although that element points the other way
    expect(texts.some((t) => /^[-−]0\.19$/.test(t))).toBe(true);
    expect(new Set(all.map((i) => i.group))).toEqual(new Set(['M']));

    const outline = all.filter((i) => i.kind === 'path' && i.tone === 'moment' && i.entity === 'member:1');
    const ys = outline.flatMap((i) => (i.kind === 'path' ? pointsOf(i.segments) : []));
    expect(Math.max(...ys)).toBeGreaterThan(40);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(-1e-6);
    const second = all
      .filter((i) => i.kind === 'path' && i.entity === 'member:2' && !i.hitArea)
      .flatMap((i) => (i.kind === 'path' ? pointsOf(i.segments) : []));
    expect(Math.min(...second)).toBeLessThan(-5);
  });

  it('writes both values at the step of a shear line', () => {
    const { texts } = items((lc) => lc.createBeamConcentratedDeformation('1', [0, 1, 0, 2], true));
    expect(texts).toContain('0.52');
    expect(texts.some((t) => /^[-−]0\.48$/.test(t))).toBe(true);
  });

  it('draws a reaction in the reactions’ tone, upwards whatever side N is set to', () => {
    const { solver, scene } = build((lc) => lc.createPrescribedDisplacement('2', { [DofID.Dz]: 0.01 } as never));
    const turned = { ...look, diagramStyle: { ...look.diagramStyle, normalOnDashedSide: true } };
    const all = influenceItems(readEditorModel(solver, 'influence'), turned, 50, scene);
    expect(new Set(all.map((i) => i.tone))).toEqual(new Set(['reaction']));
    const ys = all.flatMap((i) => (i.kind === 'path' ? pointsOf(i.segments) : []));
    expect(Math.min(...ys)).toBeLessThan(-40);
    expect(Math.max(...ys)).toBeLessThanOrEqual(1e-6);
  });

  for (const momentOnTensionSide of [true, false]) {
    it(`draws a moment reaction on the side a moment is drawn on, the tension side ${momentOnTensionSide}`, () => {
      const { solver, scene } = build((lc) => {
        lc.domain.nodes.get('1')!.bcs.add(DofID.Ry);
        lc.createPrescribedDisplacement('1', { [DofID.Ry]: -1 } as never);
      });
      expect(scene.influence.lines.get('1')?.quantity).toBe('RM');
      const style = { ...look, diagramStyle: { ...look.diagramStyle, momentOnTensionSide } };
      const all = influenceItems(readEditorModel(solver, 'influence'), style, 50, scene);
      expect(new Set(all.map((i) => i.tone))).toEqual(new Set(['reaction']));
      // drawn as a moment is, with the ordinate at its extreme: a straight line of its own
      expect(new Set(all.map((i) => i.group))).toEqual(new Set(['M']));
      const resolved = resolveScene(all, { s: 50, tx: 0, ty: 0 }, { fontSize: 14 });
      const ordinates = all.filter((i) => i.kind === 'path' && i.requires);
      expect(ordinates.length).toBeGreaterThan(0);
      // ... which stands only while its number does, and is kept with it
      expect(resolved.paths.filter((p) => p.width === 1 && p.tone === 'reaction')).toHaveLength(ordinates.length);
      // the clamp holds the first span down, a hogging moment: above the member where a moment's is drawn below
      const ys = all
        .filter((i) => i.kind === 'path' && i.entity === 'member:1' && !i.hitArea)
        .flatMap((i) => (i.kind === 'path' ? pointsOf(i.segments) : []));
      const down = momentOnTensionSide ? 1 : -1;
      expect(Math.max(...ys.map((y) => -y * down))).toBeGreaterThan(20);
      expect(Math.min(...ys.map((y) => -y * down))).toBeGreaterThanOrEqual(-1e-6);
      for (const el of scene.elements) expect(influenceDirection(el, 'RM', style.diagramStyle)[1]).toBe(down);
    });
  }

  it('agrees with the editor’s own drawing on the side, for elements either way round', () => {
    const { scene } = build((lc) => lc.createBeamConcentratedDeformation('1', [0, 0, 1, 2], true));
    for (const anchor of influenceAnchors(scene, look)) expect(anchor.dx).toBeCloseTo(0, 9);
    for (const el of scene.elements) expect(influenceDirection(el, 'M', look.diagramStyle)[1]).toBe(1);
  });

  it('is read at the pointer as η, with both values at a step', () => {
    const { solver, scene } = build((lc) => lc.createBeamConcentratedDeformation('1', [0, 1, 0, 2], true));
    const reading = influenceReadings(readEditorModel(solver, 'influence'), look, scene)!;
    const line = reading.lines.get('1')!;
    const { values } = readMember(reading.model.results!.members['1'], 2, 0.1, 5);
    expect(line.slot).toBe('V');
    expect(line.text(values[line.slot])).toBe('η = -0.48 → 0.52');
    // up on screen, whichever way an element points
    expect(line.side).toBe(-1);
    expect(reading.lines.get('2')!.side).toBe(1);
  });

  it('has the length unit for a moment', () => {
    const { solver, scene } = build((lc) => lc.createBeamConcentratedDeformation('1', [0, 0, 1, 2], true));
    const { lines, model } = influenceReadings(readEditorModel(solver, 'influence'), look, scene)!;
    const { values } = readMember(model.results!.members['1'], 2, 0.1, 5);
    expect(lines.get('1')!.text(values.M)).toBe('η = 1.03 m');
  });
});
