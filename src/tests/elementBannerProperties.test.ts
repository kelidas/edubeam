import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { mount, type VueWrapper } from '@vue/test-utils';
import { createVuetify } from 'vuetify';
import * as components from 'vuetify/components';
import * as directives from 'vuetify/directives';
import { nextTick } from 'vue';
import { i18n } from '@/plugins/i18n';
import SVGViewer from '@/components/SVGViewer.vue';
import { useAppStore } from '@/store/app';
import { useProjectStore } from '@/store/project';
import { useViewerStore } from '@/store/viewer';
import { MouseMode } from '@/mouse';
import { existingOr } from '@/utils/chosenProperty';

describe('existingOr', () => {
  const items = [{ label: 1 }, { label: 'steel' }];

  it('keeps the one chosen while it is there, and else takes the first', () => {
    expect(existingOr(items, 'steel')).toBe('steel');
    expect(existingOr(items, '1')).toBe('1');
    expect(existingOr(items, 'gone')).toBe('1');
    expect(existingOr(items, null)).toBe('1');
    expect(existingOr([], 'steel')).toBeUndefined();
  });
});

describe('the element tool in the mode banner', () => {
  let wrapper: VueWrapper;

  beforeEach(async () => {
    setActivePinia(createPinia());
    const domain = useProjectStore().solver.domain;
    for (const label of ['steel', 'timber']) domain.createMaterial(label, { e: 210e9, g: 81e9, alpha: 12e-6, d: 7850 });
    for (const label of ['beam', 'column']) {
      domain.createCrossSection(label, { a: 1, iy: 8e-5, iz: 1, dyz: 1, h: 1, k: 1e32, j: 1 });
    }
    useViewerStore().showGrid = false;
    wrapper = mount(SVGViewer, {
      props: { id: 'viewer' },
      global: { plugins: [createVuetify({ components, directives }), i18n] },
    });
    useAppStore().mouseMode = MouseMode.ADD_ELEMENT;
    await nextTick();
  });

  afterEach(() => wrapper.unmount());

  const select = (name: string) =>
    wrapper.findAllComponents(components.VSelect).find((s) => s.attributes('data-test') === `add-element-${name}`);

  it('offers the materials and cross sections of the model, the first until one is chosen', async () => {
    expect(select('mat')?.props('modelValue')).toBe('steel');
    expect(select('cs')?.props('modelValue')).toBe('beam');

    select('cs')?.vm.$emit('update:modelValue', 'column');
    await nextTick();
    expect(select('cs')?.props('modelValue')).toBe('column');
    expect(select('mat')?.props('modelValue')).toBe('steel');
  });

  it('goes back to the first once the one chosen is deleted', async () => {
    select('mat')?.vm.$emit('update:modelValue', 'timber');
    await nextTick();
    expect(select('mat')?.props('modelValue')).toBe('timber');

    useProjectStore().solver.domain.materials.delete('timber');
    await nextTick();
    expect(select('mat')?.props('modelValue')).toBe('steel');
  });
});
