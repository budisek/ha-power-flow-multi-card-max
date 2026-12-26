import { afterEach, describe, expect, it } from 'vitest';
import '../src/power-flow-multi-card';
import { FULL, languageOf, translate, type Key } from '../src/i18n';
import { CARD_KEYS, CARD_WORDS } from '../src/i18n/card-words';
import { en } from '../src/i18n/en';
import type { CardConfig, HassLike } from '../src/types';

/** Max addition: the languages of the card and its editor. */

const keys = Object.keys(en) as Key[];
/** Numbers and signs that say the same in every language, so a translation without them is a wrong or shifted one. */
const MUST: Partial<Record<Key, string>> = {
  h_layout: '28', h_columns: '3', h_idle: '10 W', soc_entity: '%', h_unit_card: 'kWh', unit_auto: 'kW', show_zero: '0 W',
  h_full_size: '3', display_percentage: 'CO₂', h_secondary_decimals: '1', grid_link: '↔', h_capacity_entity: 'MWh', zero_below: '0 W',
};

describe('translations', () => {
  it.each(Object.keys(FULL))('%s has every text, with its numbers, and circle names that fit', (language) => {
    const texts = FULL[language];
    expect(Object.keys(texts).sort()).toEqual([...keys].sort());
    for (const k of keys) expect(texts[k]!.trim(), k).toBe(texts[k]);
    for (const [k, must] of Object.entries(MUST)) expect(texts[k as Key], k).toContain(must);
    for (const k of ['grid', 'low_carbon', 'solar', 'battery'] as const) expect(texts[k]!.length, k).toBeLessThanOrEqual(16);
  });

  it('has the words on the card for many more languages', () => {
    for (const [language, words] of Object.entries(CARD_WORDS)) {
      expect(FULL, language).not.toHaveProperty([language]);
      for (const k of CARD_KEYS) expect(words[k], `${language} ${k}`).toBeTruthy();
    }
  });

  it('picks the variant, then the plain language, a related one, and English last', () => {
    expect(translate('cs', 'home')).toBe('Dům');
    expect(translate('pt-BR', 'home')).toBe('Casa');
    expect(translate('zh-Hant', 'grid')).toBe('電網');
    expect(translate('zh-Hans', 'grid')).toBe('电网');
    expect(translate('nn', 'home')).toBe('Heim');
    expect(translate('nn', 'add')).toBe('Legg til');
    expect(translate('ja', 'home')).toBe('家');
    expect(translate('ja', 'add')).toBe('Add');
    expect(translate('xx', 'home')).toBe('Home');
    expect(languageOf(undefined)).toBe('en');
  });
});

describe('the card in the language of the user', () => {
  type Card = HTMLElement & { hass: HassLike; setConfig(c: CardConfig): void; updateComplete: Promise<boolean> };
  const st = (state: string, unit = 'W') => ({ state, attributes: { unit_of_measurement: unit } });
  afterEach(() => { document.body.innerHTML = ''; });

  it('names the circles, unless the settings name them', async () => {
    const el = document.createElement('power-flow-multi-card-max') as Card;
    el.setConfig({
      type: 'custom:power-flow-multi-card-max', link_dashboard: true, grid: { entity: 'sensor.grid' }, solar: { entity: 'sensor.pv', sources: [], name: 'Střecha' },
      battery: { banks: [{ power: 'sensor.bat', soc: 'sensor.soc' }] }, consumers: { show_other: true, devices: [{ entity: 'sensor.a', name: 'A' }] },
    });
    el.hass = {
      locale: { language: 'cs' },
      states: { 'sensor.grid': st('900'), 'sensor.pv': st('100'), 'sensor.bat': st('0'), 'sensor.soc': st('20', '%'), 'sensor.a': st('300') },
    };
    document.body.appendChild(el);
    await el.updateComplete;
    const text = el.shadowRoot!.textContent!;
    for (const word of ['Síť', 'Střecha', 'Baterie', 'Dům', 'Ostatní', 'Panel Energie →']) expect(text).toContain(word);
    for (const word of ['Grid', 'Solar', 'Battery', 'Home', 'Other', 'Energy']) expect(text).not.toContain(word);
  });
});
