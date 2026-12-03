import { describe, it, expect, beforeEach } from 'vitest';
import { nextTick } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { useViewerStore } from '@/store/viewer';

describe('result scale factors', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('starts at one for every quantity', () => {
    for (const scale of Object.values(useViewerStore().resultScale)) expect(scale).toBe(1);
  });

  it('is restored by a settings reset', () => {
    const viewerStore = useViewerStore();

    viewerStore.resultScale.bendingMoment = 4;
    viewerStore.reset();

    expect(viewerStore.resultScale.bendingMoment).toBe(1);
  });
});

/** The influence line is read off its shape; a moment diagram of its dislocations says nothing. */
describe('what each analysis draws', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('leaves the static results out of the influence lines, and keeps their switches', async () => {
    const viewerStore = useViewerStore();

    expect(viewerStore.drawBendingMoment).toBe(true);
    expect(viewerStore.drawInfluenceShape).toBe(false);

    viewerStore.analysis = 'influence';
    await nextTick();

    expect(viewerStore.drawBendingMoment).toBe(false);
    expect(viewerStore.drawReactions).toBe(false);
    expect(viewerStore.drawInfluenceLine).toBe(true);
    // the deflected shape is there to switch on
    expect(viewerStore.drawInfluenceShape).toBe(false);
    viewerStore.showInfluenceShape = true;
    expect(viewerStore.drawInfluenceShape).toBe(true);

    viewerStore.analysis = 'static';

    expect(viewerStore.drawBendingMoment).toBe(true);
  });
});
