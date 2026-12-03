import { beforeEach, describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { createVuetify } from 'vuetify';
import * as components from 'vuetify/components';
import * as directives from 'vuetify/directives';
import { DofID } from '@edubeam/fem';
import { useAppStore } from '@/store/app';
import { useProjectStore } from '@/store/project';
import { useViewerStore } from '@/store/viewer';
import InfluenceDiagram from '@/components/svg/InfluenceDiagram.vue';
import SectionResults from '@/components/SectionResults.vue';

const build = async () => {
  const store = useProjectStore();
  const domain = store.solver.domain;
  domain.createMaterial('m', { e: 210e9, g: 81e9, alpha: 1.2e-5, d: 7850 });
  domain.createCrossSection('cs', { a: 1e-2, iy: 1e-5, h: 0.2, k: 1e6 });
  domain.createNode('1', [0, 0, 0], [DofID.Dx, DofID.Dz]);
  domain.createNode('2', [8, 0, 0], [DofID.Dz]);
  domain.createBeam2D('b', ['1', '2'], 'm', 'cs');
  useViewerStore().analysis = 'influence';
  await nextTick();
  return store;
};

const diagram = () =>
  mount(InfluenceDiagram, {
    props: { element: useProjectStore().beams[0], scale: 50, resultLabelMode: 'axis' },
  });

describe('the influence diagram', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('is drawn in the colours of its quantity with both values at a step', async () => {
    const store = await build();
    store.loadCase.createBeamConcentratedDeformation('b', [0, 2, 0, 2], true);
    store.solveNow();
    const w = diagram();
    expect(w.find('g.shear polyline').exists()).toBe(true);
    const texts = w.findAll('text:not(.filter-text-label)').map((t) => Number(t.text().replace(',', '.')));
    expect(texts).toEqual([-0.25, 0.75]);
  });

  it('hatches and writes degrees as the diagrams are set to', async () => {
    const store = await build();
    Object.assign(useViewerStore().diagramStyle, { fill: 'hatch', showDegrees: true });
    store.loadCase.createBeamConcentratedDeformation('b', [0, 0, 1, 2], true);
    store.solveNow();
    const w = diagram();
    expect(w.find('g.moment path.hatch').exists()).toBe(true);
    expect(w.findAll('.degree-label:not(.filter-text-label)').map((t) => t.text())).toEqual(['1°', '1°']);
  });

  it('is not drawn for two movements at once, nor in the static analysis', async () => {
    const store = await build();
    const one = store.loadCase.createBeamConcentratedDeformation('b', [0, 0, 1, 2], true);
    store.loadCase.createBeamConcentratedDeformation('b', [0, 0, 1, 4], true);
    store.solveNow();
    expect(store.influence.problem).toBe('several');
    expect(diagram().find('polyline').exists()).toBe(false);

    one.active = false;
    store.solveNow();
    expect(diagram().find('polyline').exists()).toBe(true);

    useViewerStore().analysis = 'static';
    await nextTick();
    store.solveNow();
    expect(store.influenceLine('b')).toBeNull();
    expect(useViewerStore().drawInfluenceLine).toBe(false);
  });

  it('has a column of its own in the section results', async () => {
    const store = await build();
    store.loadCase.createPrescribedDisplacement('1', { [DofID.Dz]: 0.02 } as never);
    store.solveNow();
    expect(useAppStore().workspace).toBe('influence');
    const w = mount(SectionResults, {
      props: { label: 'b' },
      global: {
        plugins: [createVuetify({ components, directives })],
        mocks: { $t: (key: string) => key },
      },
    });
    expect(w.findAll('thead th').at(-1)!.text()).toContain('η');
    const last = w.findAll('tbody tr').map((r) => r.findAll('td').at(-1)!.text());
    expect(last[0]).toMatch(/^1$/);
    // a half, however the number style writes it
    expect(last[4]).toMatch(/^(0[.,]5|5·10)/);
    expect(last[8]).toBe('0');
  });
});
