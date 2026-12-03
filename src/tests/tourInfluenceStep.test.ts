import { describe, it, expect } from 'vitest';
import { i18n } from '@/plugins/i18n';

/**
 * "Influence lines" names the analysis but not the method behind it, and the kinematic method is the
 * whole of it: release the section with a unit deformation and read the deflected shape.
 */
describe('the step of the tour about influence lines', () => {
  it('says what the method is, in both languages that are kept up to date', () => {
    const was = i18n.global.locale.value;

    for (const locale of ['en', 'cs']) {
      i18n.global.locale.value = locale;
      expect(i18n.global.t('tour.influence.title'), locale).not.toBe('tour.influence.title');
      expect(i18n.global.t('tour.influence.description'), locale).toMatch(/kinematic|kinematick/);
    }

    i18n.global.locale.value = was;
  });
});
