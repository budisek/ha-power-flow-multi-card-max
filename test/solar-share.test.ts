import { afterEach, describe, expect, it } from 'vitest';
import '../src/power-flow-multi-card';
import { iconAndText, shareText, solarShare } from '../src/solar-share';
import type { CardConfig, HassLike } from '../src/types';

/** Max addition: the share of the panels' peak power on the solar circle. */

type Card = HTMLElement & { hass: HassLike; setConfig(c: CardConfig): void; updateComplete: Promise<boolean> };
const st = (state: string, unit = 'W') => ({ state, attributes: { unit_of_measurement: unit } });
const config: CardConfig = {
  type: 'custom:power-flow-multi-card-max', layout: 'vertical', grid: { entity: 'sensor.grid' },
  solar: { entity: 'sensor.pv', peak_power: 9.6, sources: [], secondary_info: { entity: 'sensor.today' } },
};
async function solar(c: CardConfig, pv: string, extra: Partial<HassLike> = {}): Promise<Element> {
  document.body.innerHTML = '';
  const el = document.createElement('power-flow-multi-card-max') as Card;
  el.setConfig(c);
  el.hass = { states: { 'sensor.grid': st('1000'), 'sensor.pv': st(pv), 'sensor.today': st('12.3', 'kWh') }, ...extra };
  document.body.appendChild(el);
  await el.updateComplete;
  return el.shadowRoot!.querySelector('[data-node="solar"]')!;
}
const beside = (n: Element) => n.querySelector('[data-icon-text]')?.textContent?.trim();
const arc = (n: Element) => n.querySelector('[data-gauge]');
/** Filled part of the gauge, 0 to 1. */
const filled = (n: Element) => {
  const [on, all] = arc(n)!.getAttribute('stroke-dasharray')!.split(' ').map(Number);
  return on / all;
};

afterEach(() => { document.body.innerHTML = ''; });

describe('share of the peak power', () => {
  it('is in whole percent of the kWp, above 100 too', () => {
    expect(solarShare(9.6, 4800)).toBe(50);
    expect(solarShare('9.6', 1344)).toBe(14);
    expect(solarShare(9.6, 11232)).toBe(117);
    expect(solarShare(9.6, -5)).toBe(0);
  });

  it('is unknown without a usable peak power or reading', () => {
    for (const peak of [undefined, 0, -3, '', 'abc', Infinity]) expect(solarShare(peak, 5000), String(peak)).toBeNull();
    expect(solarShare(9.6, null)).toBeNull();
  });

  it('has no text at 0 % or when unknown', () => {
    expect([54, 0, null].map(shareText)).toEqual(['54%', undefined, undefined]);
  });

  it('centres the icon and the text together', () => {
    const { icon, text } = iconAndText(100, 15, '54%', 10);
    const width = (2 * 0.56 + 0.73) * 10;
    expect(text - icon).toBeCloseTo(15 / 2 + 1.5 + width / 2);
    expect(icon - 15 / 2 + text + width / 2).toBeCloseTo(200);
  });

  it('fills the border and stands next to the icon', async () => {
    const n = await solar(config, '4800');
    expect(beside(n)).toBe('50%');
    expect(filled(n)).toBeCloseTo(0.5);
    expect(n.querySelector('.bg')!.classList.contains('gauge')).toBe(true);
    expect(n.querySelector('title')!.textContent).toMatch(/ · 50% \(9\.6 kWp\)$/);
    // Today's energy and the power stay as they were.
    expect(n.textContent).toContain('12.3 kWh');
    expect(n.textContent).toContain('4.8 kW');
  });

  it('stops at a full border but tells the real number above 100 %', async () => {
    const n = await solar(config, '11232');
    expect(beside(n)).toBe('117%');
    expect(filled(n)).toBeCloseTo(1);
  });

  it('leaves an empty border and no percentage at night', async () => {
    const n = await solar(config, '0');
    expect(beside(n)).toBeUndefined();
    expect(arc(n)).toBeNull();
    expect(n.querySelector('.bg')!.classList.contains('gauge')).toBe(true);
  });

  it('changes nothing without the option, or when solar is unavailable', async () => {
    const { peak_power: _off, ...plain } = config.solar!;
    for (const n of [await solar({ ...config, solar: plain }, '4800'), await solar(config, 'unavailable')]) {
      expect(beside(n)).toBeUndefined();
      expect(arc(n)).toBeNull();
      expect(n.querySelector('.bg')!.getAttribute('class')).toBe('bg');
      expect(n.querySelector('title')!.textContent).not.toContain('%');
    }
  });

  it('is off in energy mode, where the circle shows kWh', async () => {
    const n = await solar({ ...config, mode: 'energy', grid: { entity: 'sensor.grid', energy: { consumption: 'sensor.in', production: 'sensor.out' } },
      solar: { ...config.solar!, energy: 'sensor.today' } }, '4800', { callWS: async () => ({ change: 5 }) } as Partial<HassLike>);
    expect(beside(n)).toBeUndefined();
    expect(arc(n)).toBeNull();
  });
});
