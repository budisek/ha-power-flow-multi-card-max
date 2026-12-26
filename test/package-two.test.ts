import { afterEach, describe, expect, it, vi } from 'vitest';
import '../src/power-flow-multi-card';
import { durationParts, timeLeft } from '../src/battery-time';
import { costNow, formatCost, gridOutage } from '../src/grid-extras';
import { geometryFor } from '../src/geometry';
import type { CardConfig, HassLike } from '../src/types';

/** Max additions: the battery's time to empty or full, self-sufficiency, the cost per hour and a grid outage. */

type Card = HTMLElement & { hass: HassLike; setConfig(c: CardConfig): void; updateComplete: Promise<boolean> };
const st = (state: string, unit = 'W') => ({ state, attributes: { unit_of_measurement: unit } });
const states = {
  'sensor.grid': st('1000'), 'sensor.pv': st('500'), 'sensor.bat': st('1500'), 'sensor.soc': st('50', '%'),
  'sensor.buy': st('3.70', 'Kč/kWh'), 'sensor.sell': st('1.50', 'Kč/kWh'), 'sensor.status': st('On-Grid', ''),
};
const config: CardConfig = {
  type: 'custom:power-flow-multi-card-max', layout: 'vertical', solar_on_top: true, grid: { entity: 'sensor.grid' }, solar: { entity: 'sensor.pv', sources: [] },
  battery: { banks: [{ power: 'sensor.bat', soc: 'sensor.soc', capacity: 10, min_soc: 20, name: 'B' }] },
};
async function mount(c: CardConfig, more: HassLike['states'] = {}, extra: Partial<HassLike> = {}): Promise<Card> {
  document.body.innerHTML = '';
  const el = document.createElement('power-flow-multi-card-max') as Card;
  el.setConfig(c);
  el.hass = { states: { ...states, ...more }, ...extra };
  document.body.appendChild(el);
  await el.updateComplete;
  return el;
}
const node = (el: Card, kind: string) => el.shadowRoot!.querySelector(`[data-node="${kind}"]`);
const texts = (n: Element | null) => Array.from(n?.querySelectorAll('text:not(.label)') ?? []).map((t) => t.textContent!.trim());
const title = (n: Element | null) => n!.querySelector('title')!.textContent;

afterEach(() => { document.body.innerHTML = ''; });

describe('time to empty or full', () => {
  it('counts down to the discharge limit, and up to full with a tenth lost', () => {
    expect(timeLeft(10, 50, 1500, 20)).toEqual({ hours: 2, charging: false });
    expect(timeLeft(10, 50, 1500)!.hours).toBeCloseTo(5 / 1.5);
    expect(timeLeft(10, 55, -1000)).toEqual({ hours: 5, charging: true });
  });

  it('says nothing at rest, at the limit, when full, for a tiny power, or when something is unknown', () => {
    const cases: [number | null, number | null, number | null, number][] = [[10, 50, 0, 20], [10, 20, 900, 20], [10, 15, 900, 20], [10, 100, -900, 20], [10, 90, 5, 0], [null, 50, 900, 0], [10, null, 900, 0], [10, 50, null, 0]];
    for (const args of cases) expect(timeLeft(...args), String(args)).toBeNull();
  });

  it('writes short parts', () => {
    expect([0.001, 0.75, 1, 3.34, 9.98, 14.4].map((h) => durationParts(h).join(' '))).toEqual(['1 min', '45 min', '1 h', '3 h 20 min', '10 h', '14 h']);
  });

  it('takes the place of the charge on a small bank circle, only when switched on', async () => {
    expect(texts(node(await mount(config), 'bank'))).toEqual(['50%']);
    const on = { ...config, battery: { ...config.battery!, show_time: true } };
    const el = await mount(on);
    expect(texts(node(el, 'bank'))).toEqual(['2 h']);
    expect(title(node(el, 'bank'))).toBe('B: 50% · 1.5 kW · Empty in 2 h');
    expect(title(node(await mount(on, { 'sensor.bat': st('-1000') }), 'bank'))).toContain('Full in 5 h 35 min');
    expect(texts(node(await mount(on, { 'sensor.bat': st('0') }), 'bank'))).toEqual(['50%']);
    expect(texts(node(await mount(on, { 'sensor.soc': st('20', '%') }), 'bank'))).toEqual(['20%']);
  });

  it('is one more line on a full-size bank circle', async () => {
    const battery = { ...config.battery!, show_time: true };
    expect(texts(node(await mount({ ...config, layout: 'horizontal', battery }), 'bank'))).toEqual(['50%', '↑ 1.5 kW', '2 h']);
    expect(texts(node(await mount({ ...config, layout: 'horizontal', battery: { ...battery, bank_names_inside: true } }), 'bank'))).toEqual(['50%', '↑ 1.5 kW', '2 h', 'B']);
  });
});

describe('self-sufficiency', () => {
  const share = (el: Card) => el.shadowRoot!.querySelector('[data-self-sufficiency] text')?.textContent;

  it('is off by default, and now comes from the flows', async () => {
    expect(share(await mount(config))).toBeUndefined();
    const el = await mount({ ...config, home: { self_sufficiency: 'now' } });
    expect(share(el)).toBe('67%');
    expect(title(node(el, 'home'))).toBe('Home · Self-sufficiency (Now): 67%');
    expect(share(await mount({ ...config, home: { self_sufficiency: 'now' } }, { 'sensor.grid': st('0'), 'sensor.pv': st('0'), 'sensor.bat': st('0') }))).toBe('—');
  });

  it('takes today from the statistics while the rest shows the power of this moment', async () => {
    const kwh: Record<string, number> = { 'sensor.in': 30, 'sensor.out': 2, 'sensor.home_e': 40, 'sensor.pv_e': 9, 'sensor.ch': 1, 'sensor.dis': 4 };
    const callWS = vi.fn(async (m: Record<string, unknown>) => ({ change: kwh[m.statistic_id as string] ?? null })) as unknown as HassLike['callWS'];
    const c: CardConfig = { ...config, grid: { ...config.grid, energy: { consumption: 'sensor.in', production: 'sensor.out' } }, home: { self_sufficiency: 'today', energy: 'sensor.home_e' } };
    const el = await mount(c, {}, { callWS });
    expect(share(el)).toBe('—');
    await vi.waitFor(() => expect(share(el)).toBe('25%'));
    expect(texts(node(el, 'home'))).toContain('3.0 kW');
    // Without a counter of home it is what came in less what went out.
    const banks = [{ ...config.battery!.banks[0], energy: { charge: 'sensor.ch', discharge: 'sensor.dis' } }];
    const computed = await mount({ ...c, home: { self_sufficiency: 'today' }, solar: { ...config.solar!, energy: 'sensor.pv_e' }, battery: { banks } }, {}, { callWS });
    await vi.waitFor(() => expect(share(computed)).toBe('25%'));
  });

  it('asks for no statistics when it is not on', async () => {
    const callWS = vi.fn(async () => ({}));
    await mount({ ...config, grid: { ...config.grid, energy: { consumption: 'sensor.in', production: 'sensor.out' } }, home: { self_sufficiency: 'now' } }, {}, { callWS: callWS as unknown as HassLike['callWS'] });
    expect(callWS).not.toHaveBeenCalled();
  });
});

describe('cost per hour', () => {
  const cost = (price: CardConfig['grid']['price'], i: number | null, e: number | null, more = {}) =>
    costNow({ states: { ...states, ...more }, config: { currency: 'EUR' } }, { ...config, grid: { ...config.grid, price } }, i, e);

  it('is what import costs less what export earns', () => {
    expect(cost(undefined, 1000, 0)).toBeUndefined();
    expect(cost({ buy: 'sensor.buy', sell: 'sensor.sell' }, 2000, 0)).toEqual({ perHour: 7.4, currency: 'Kč' });
    expect(cost({ buy: 'sensor.buy', sell: 'sensor.sell' }, 0, 2000)).toEqual({ perHour: -3, currency: 'Kč' });
    expect(cost({ buy: 'sensor.buy' }, 0, 2000)!.perHour).toBe(0);
    // A negative feed-in price makes export cost money.
    expect(cost({ buy: 'sensor.buy', sell: 'sensor.neg' }, 0, 2000, { 'sensor.neg': st('-0.5', 'Kč/kWh') })!.perHour).toBe(1);
  });

  it('takes plain numbers and other units, and knows when it does not know', () => {
    expect(cost({ buy: 0.3 }, 1000, 0)).toEqual({ perHour: 0.3, currency: 'EUR' });
    expect(cost({ buy: 'sensor.mwh' }, 1000, 0, { 'sensor.mwh': st('90', 'EUR/MWh') })).toEqual({ perHour: 0.09, currency: 'EUR' });
    expect(cost({ buy: 'sensor.buy' }, 1000, 0, { 'sensor.buy': st('unavailable') })!.perHour).toBeNull();
    expect(cost({ buy: 'sensor.buy' }, null, null)!.perHour).toBeNull();
    expect([3.7, 0.004, -1.2, 12.34, 123.4, 9.996].map(formatCost)).toEqual(['3.70', '0', '+1.20', '12.3', '123', '10.0']);
  });

  it('shows in a small circle that opens the price', async () => {
    const c = { ...config, grid: { ...config.grid, price: { buy: 'sensor.buy', sell: 'sensor.sell' } } };
    expect(node(await mount(config), 'grid-cost')).toBeNull();
    const el = await mount(c);
    expect(texts(node(el, 'grid-cost'))).toEqual(['3.70', 'Kč/h']);
    expect(title(node(el, 'grid-cost'))).toBe('You pay now: 3.70 Kč/h');
    const seen: string[] = [];
    el.addEventListener('hass-more-info', (e) => seen.push((e as CustomEvent).detail.entityId));
    node(el, 'grid-cost')!.dispatchEvent(new Event('click', { bubbles: true }));
    expect(seen).toEqual(['sensor.buy']);
    const earning = await mount(c, { 'sensor.grid': st('-2000'), 'sensor.pv': st('4000') });
    expect(texts(node(earning, 'grid-cost'))).toEqual(['+3.00', 'Kč/h']);
    expect(title(node(earning, 'grid-cost'))).toBe('You earn now: 3.00 Kč/h');
    const daily: CardConfig = { ...c, mode: 'energy', grid: { ...c.grid, energy: { consumption: 'sensor.in', production: 'sensor.out' } } };
    expect(node(await mount(daily), 'grid-cost')).toBeNull();
  });

  it.each([['horizontal', false], ['vertical', false], ['vertical', true]] as const)('stays clear of every other circle (%s, solar on top: %s)', (layout, top) => {
    const g = geometryFor(layout, top);
    for (const outside of [false, true]) {
      const p = g.costPill(outside);
      const others = [...Object.values(g.nodes), ...g.solarPills(4), ...g.bankPills(4), ...g.slots(12, 2, outside)];
      for (const o of others) expect(Math.hypot(o.x - p.x, o.y - p.y), JSON.stringify([p, o])).toBeGreaterThan(o.r + p.r);
    }
  });
});

describe('grid outage', () => {
  const down = (outage: CardConfig['grid']['outage'], state: string) =>
    gridOutage({ states: { 'sensor.x': st(state, '') } }, { ...config, grid: { ...config.grid, outage } });

  it('is a state, "on" by default, or a value below a limit', () => {
    expect(down(undefined, 'on')).toBe(false);
    expect(down({ entity: 'sensor.x' }, 'on')).toBe(true);
    expect(down({ entity: 'sensor.x' }, 'off')).toBe(false);
    expect(down({ entity: 'sensor.x', state: 'Off-Grid' }, 'off-grid')).toBe(true);
    expect(down({ entity: 'sensor.x', below: 100 }, '0')).toBe(true);
    expect(down({ entity: 'sensor.x', below: 100 }, '230')).toBe(false);
    for (const s of ['unavailable', 'unknown', '']) expect(down({ entity: 'sensor.x', below: 100 }, s), s).toBe(false);
    expect(down({ entity: 'sensor.missing' }, 'on')).toBe(false);
  });

  it('turns the grid circle red and says so instead of the powers', async () => {
    const c = { ...config, grid: { ...config.grid, name: 'Grid', outage: { entity: 'sensor.status', state: 'Off-Grid' } } };
    expect(texts(node(await mount(c), 'grid'))).toContain('→ 1.0 kW');
    const el = await mount(c, { 'sensor.status': st('Off-Grid', '') });
    expect(texts(node(el, 'grid'))).toEqual(['Outage', 'Grid']);
    expect(node(el, 'grid')!.querySelector('circle.bg')!.getAttribute('stroke')).toBe('#e53935');
    expect(title(node(el, 'grid'))).toBe('Grid: Outage');
  });
});
