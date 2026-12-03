import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { nextTick } from 'vue';
import { DofID } from '@edubeam/fem';
import { resolveUnits, type PlotLayer } from '@edubeam/plot';
import { useProjectStore } from '@/store/project';
import { useViewerStore } from '@/store/viewer';
import { i18n } from '@/plugins/i18n';
import { buildEditorScene, editorSceneOptions, editorSheet, readEditorModel } from '@/utils/plotDrawing';
import { influenceSheet } from '@/utils/plotInfluence';
import { dislocationPlaces } from '@/utils/plotDislocations';
import { useEditorDiagramScales, useInfluenceScene } from '@/utils/useEditorLook';
import { DEFAULT_DIAGRAM_STYLE } from '@/utils/diagramStyle';

const look = {
  units: resolveUnits(),
  numberFormat: new Intl.NumberFormat('en'),
  displacementText: String,
  fontSize: 14,
  resultsScalePx: 48,
  diagramStyle: { ...DEFAULT_DIAGRAM_STYLE },
  supportSize: 1,
  resultLabelMode: 'axis' as const,
};

const build = async (values: number[]) => {
  const store = useProjectStore();
  const d = store.solver.domain;
  d.createMaterial('m', { e: 210e9, g: 81e9, alpha: 1.2e-5, d: 7850 });
  d.createCrossSection('cs', { a: 1e-2, iy: 1e-5, h: 0.2, k: 1e6 });
  d.createNode('1', [0, 0, 0], [DofID.Dx, DofID.Dz]);
  d.createNode('2', [6, 0, 0], [DofID.Dz]);
  d.createBeam2D('b', ['1', '2'], 'm', 'cs');
  store.solver.loadCases[0].createBeamElementUniformEdgeLoad('b', [0, 2000], true);
  useViewerStore().analysis = 'influence';
  await nextTick();
  store.loadCase.createBeamConcentratedDeformation('b', values, true);
  store.solveNow();
  const base = readEditorModel(store.solver, 'influence');
  return influenceSheet(base, look, useInfluenceScene(false).value!, 48 * store.defoScale, String);
};

const groups = (model: Awaited<ReturnType<typeof build>>, ...layers: PlotLayer[]) =>
  buildEditorScene(model, editorSceneOptions(look, new Set(layers), 50));

describe('the influence lines on a sheet', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('have their movement for the loads, and none of the real ones', async () => {
    const items = groups(await build([0, 0, 1, 2]), 'loads');
    expect(items.length).toBeGreaterThan(0);
    expect(new Set(items.map((i) => i.entity))).toEqual(new Set(['elementLoad:0']));
    // two half circles and their heads, a hinge, and the size
    expect(items.filter((i) => i.kind === 'path')).toHaveLength(4);
    expect(items.filter((i) => i.kind === 'circle')).toHaveLength(1);
    expect(items.find((i) => i.kind === 'text')).toMatchObject({ text: '1' });
    expect(dislocationPlaces(useProjectStore().loadCase)).toEqual([2]);
  });

  it('draw the line and the stepping shape each in its own figure', async () => {
    const model = await build([0, 1, 0, 2]);
    expect(new Set(groups(model, 'N', 'V', 'M').map((i) => i.group))).toEqual(new Set(['V']));
    const [shape] = groups(model, 'w');
    expect(shape).toMatchObject({ kind: 'path', group: 'w' });
    const ys = shape.kind === 'path' ? shape.segments.flatMap((s) => ('p' in s ? [s.p.dy] : [])) : [];
    // the largest step between neighbours is the dislocation, which nothing rounds off
    const steps = ys.slice(1).map((y, i) => Math.abs(y - ys[i]));
    expect(Math.max(...steps)).toBeCloseTo(48 * useProjectStore().defoScale, 3);
  });

  it('keep room for the lines above and below, and the full width', async () => {
    const model = await build([0, 0, 1, 2]);
    const [figure] = editorSheet(model, look, [new Set<PlotLayer>(['members', 'M'])], {
      width: 600,
      maxHeight: 400,
      padding: 12,
    });
    expect(figure.fit.width).toBe(600);
    expect(figure.fit.s * 6).toBeGreaterThan(480);
    expect(figure.fit.ty).toBeGreaterThan(48);
    expect(figure.fit.height - figure.fit.ty).toBeGreaterThan(48);
  });

  it('are not stretched by what the canvas is, nor are the static results', async () => {
    await build([0, 0, 1, 2]);
    const viewer = useViewerStore();
    const plain = useInfluenceScene(false).value!.reach.length;
    const moment = useEditorDiagramScales(false).value.M;
    viewer.resultScale.influenceLine = 3;
    viewer.resultScale.bendingMoment = 3;
    expect(useInfluenceScene(false).value!.reach.length).toBe(plain);
    expect(useInfluenceScene().value!.reach.length).toBeCloseTo(3 * plain, 9);
    expect(useEditorDiagramScales(false).value.M).toBe(moment);
  });
});

describe('the tour', () => {
  it('names the analyses where they are picked', () => {
    const was = i18n.global.locale.value;
    for (const locale of ['en', 'cs'] as const) {
      i18n.global.locale.value = locale;
      expect(i18n.global.t('tour.viewerControls.description')).toMatch(/influence lines|příčinkové čáry/);
    }
    i18n.global.locale.value = was;
  });
});
