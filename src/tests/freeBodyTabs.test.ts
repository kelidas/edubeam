import { describe, it, expect, beforeEach } from 'vitest';
import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createVuetify } from 'vuetify';
import * as components from 'vuetify/components';
import * as directives from 'vuetify/directives';
import { DofID } from '@edubeam/fem';
import { i18n } from '@/plugins/i18n';
import { useProjectStore } from '@/store/project';
import { equilibriumMode } from '@/utils/nodeEquilibrium';
import ElementMatrices from '@/components/ElementMatrices.vue';

/** A portal frame: two clamps, a load on the left knee and a uniform load on the beam. */
const build = (solve = true) => {
  const store = useProjectStore();
  const { domain } = store.solver;

  domain.createMaterial('m', { e: 210e9, g: 81e9, alpha: 1.2e-5, d: 7850 });
  domain.createCrossSection('cs', { a: 1e-2, iy: 1e-5, h: 0.2, k: 1e32 });
  domain.createNode('1', [0, 0, 0], [DofID.Dx, DofID.Dz, DofID.Ry]);
  domain.createNode('2', [0, 0, -3], []);
  domain.createNode('3', [4, 0, -3], []);
  domain.createNode('4', [4, 0, 0], [DofID.Dx, DofID.Dz, DofID.Ry]);
  domain.createBeam2D('a', ['1', '2'], 'm', 'cs');
  domain.createBeam2D('b', ['2', '3'], 'm', 'cs', [false, true]);
  domain.createBeam2D('c', ['3', '4'], 'm', 'cs');
  store.solver.loadCases[0].createNodalLoad('2', { [DofID.Dx]: 5000 });
  store.solver.loadCases[0].createBeamElementUniformEdgeLoad('b', [0, 2000], true);

  if (solve) store.solver.solve();

  return store;
};

const global = { plugins: [i18n, createVuetify({ components, directives })] };

const tab = (wrapper: ReturnType<typeof mount>, title: string) =>
  wrapper.findAll('.v-tab').find((t) => t.text() === title)!;

describe('the free body tabs of the matrices widget', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('draws an element with its load, its hinge and the forces at its ends', async () => {
    build();
    const wrapper = mount(ElementMatrices, { props: { label: 'b' }, global });

    await tab(wrapper, i18n.global.t('freeBody.elementTab')).trigger('click');

    const svg = wrapper.find('svg.free-body');
    expect(svg.exists()).toBe(true);
    // drawn as the canvas draws it: both nodes, the bottom fibres, a hinge only at the released end
    expect(svg.findAll('rect.node')).toHaveLength(2);
    expect(svg.find('line.fibres').exists()).toBe(true);
    expect(svg.findAll('circle.hinge')).toHaveLength(1);
    // the uniform load is a band of arrows
    expect(svg.findAll('.load polygon.band')).toHaveLength(1);
    expect(svg.findAll('.force polygon').length).toBeGreaterThan(0);
  });

  it('writes the sums out, and names its arrows or gives them values', async () => {
    build();
    const wrapper = mount(ElementMatrices, { props: { label: 'b' }, global });
    await tab(wrapper, i18n.global.t('freeBody.elementTab')).trigger('click');

    expect(wrapper.findAll('.sums .lhs').map((l) => l.text())).toEqual(['ΣFx', 'ΣFz', 'ΣM2']);
    // everything adds up to nothing
    expect(wrapper.findAll('.sums .font-weight-medium').map((t) => t.text())).toEqual(['0.00', '0.00', '0.00']);
    const arrows = () => wrapper.findAll('.force > g text').map((t) => t.text());
    // the released end has no moment
    expect(arrows()).toEqual(['X2', 'Z2', 'X3', 'Z3', 'M2']);

    equilibriumMode.value = 'values';
    await wrapper.vm.$nextTick();
    expect(arrows().every((t) => /^\d/.test(t))).toBe(true);
    equilibriumMode.value = 'symbols';
  });

  it('says there is nothing to draw before a solve', async () => {
    build(false);
    const wrapper = mount(ElementMatrices, { props: { label: 'b' }, global });
    await tab(wrapper, i18n.global.t('freeBody.elementTab')).trigger('click');

    expect(wrapper.text()).toContain(i18n.global.t('common.notSolved'));
  });
});
