import { afterEach, describe, expect, it, vi } from 'vitest';
import '../src/power-flow-multi-card';
import { lineWidth } from '../src/units';
import type { CardConfig, HassLike } from '../src/types';

/** Max additions: the zero threshold, line width by power, and actions on every circle. */

type Card = HTMLElement & { hass: HassLike; setConfig(c: CardConfig): void; updateComplete: Promise<boolean> };
const st = (state: string, unit = 'W') => ({ state, attributes: { unit_of_measurement: unit } });
const states = {
  'sensor.grid': st('3000'), 'sensor.pv': st('4'), 'sensor.bat': st('-2'), 'sensor.soc': st('20', '%'), 'sensor.fossil': st('50', '%'),
  'sensor.home': st('3000'), 'sensor.boiler': st('2000'), 'sensor.freezer': st('1'),
};
const config: CardConfig = {
  type: 'custom:power-flow-multi-card-max', grid: { entity: 'sensor.grid' }, solar: { entity: 'sensor.pv', sources: [] },
  low_carbon: { entity: 'sensor.fossil' }, battery: { banks: [{ power: 'sensor.bat', soc: 'sensor.soc' }] }, home: { entity: 'sensor.home' },
  consumers: { show_idle: true, devices: [{ entity: 'sensor.boiler', name: 'Boiler' }, { entity: 'sensor.freezer', name: 'Freezer' }] },
};
async function mount(c: CardConfig): Promise<Card> {
  const el = document.createElement('power-flow-multi-card-max') as Card;
  el.setConfig(c);
  el.hass = { states };
  document.body.appendChild(el);
  await el.updateComplete;
  return el;
}
const all = (el: Card, selector: string) => Array.from(el.shadowRoot!.querySelectorAll(selector));
const dots = (el: Card) => all(el, '[data-dot]').map((d) => d.getAttribute('data-dot'));
const width = (el: Card, flow: string) => /stroke-width:([\d.]+)/.exec(all(el, `[data-flow="${flow}"]`)[0].getAttribute('style') ?? '')?.[1];

afterEach(() => { document.body.innerHTML = ''; vi.useRealTimers(); });

describe('zero_below', () => {
  it('leaves small readings alone by default', async () => {
    const el = await mount(config);
    expect(dots(el)).toEqual(expect.arrayContaining(['bank-0', 'consumer-1']));
    expect(all(el, '[data-node="consumer"]')[1].textContent).toContain('1 W');
  });

  it('counts smaller readings of every kind as 0, and keeps those at the threshold', async () => {
    const el = await mount({ ...config, zero_below: 4 });
    expect(dots(el)).not.toContain('bank-0');
    expect(dots(el)).not.toContain('consumer-1');
    expect(all(el, '[data-node="battery"]')[0].textContent).toContain('↓ 0 W');
    expect(all(el, '[data-node="solar"]')[0].textContent).toContain('4 W');
    expect(all(el, '[data-node="consumer"]')[1].hasAttribute('data-idle')).toBe(true);
    document.body.innerHTML = '';
    const higher = await mount({ ...config, zero_below: 5 });
    expect(all(higher, '[data-node="solar"]')[0].textContent).toContain('0 W');
    expect(dots(higher)).toEqual(expect.arrayContaining(['grid-home', 'consumer-0']));
  });
});

describe('scale_lines', () => {
  it('grows with the power and stays between two widths', () => {
    const widths = [1, 100, 1000, 3000, 10000].map((w) => lineWidth(w, false));
    expect(widths).toEqual([...widths].sort((a, b) => a - b));
    expect(new Set(widths).size).toBe(5);
    expect(lineWidth(50000, false)).toBe(lineWidth(10000, false));
    expect(lineWidth(0, false)).toBeGreaterThan(0);
  });

  it('is off by default; on, a line with nothing in it keeps the plain width and the dot is wider than its line', async () => {
    expect(width(await mount(config), 'grid-home')).toBeUndefined();
    document.body.innerHTML = '';
    const el = await mount({ ...config, scale_lines: true, zero_below: 5 });
    const home = Number(width(el, 'grid-home'));
    expect(home).toBe(lineWidth(3000, false));
    expect(Number(width(el, 'consumer'))).toBeLessThan(home);
    expect(width(el, 'solar-home')).toBeUndefined();
    expect(Number(all(el, '[data-dot="grid-home"]')[0].getAttribute('r')) * 2).toBeGreaterThan(home);
  });
});

describe('actions on every circle', () => {
  const circles: [string, string, (a: object) => CardConfig][] = [
    ['grid', 'sensor.grid', (a) => ({ ...config, grid: { ...config.grid, ...a } })],
    ['low-carbon', 'sensor.fossil', (a) => ({ ...config, low_carbon: { ...config.low_carbon!, ...a } })],
    ['solar', 'sensor.pv', (a) => ({ ...config, solar: { ...config.solar!, ...a } })],
    ['home', 'sensor.home', (a) => ({ ...config, home: { ...config.home, ...a } })],
    ['consumer', 'sensor.boiler', (a) => ({ ...config, consumers: { devices: [{ ...config.consumers!.devices[0], ...a }] } })],
  ];
  const events = (el: Card) => {
    const seen: [string, any][] = [];
    for (const name of ['hass-more-info', 'hass-action']) el.addEventListener(name, (e) => seen.push([name, (e as CustomEvent).detail]));
    return seen;
  };
  const press = (n: Element, type: string) => n.dispatchEvent(new Event(type, { bubbles: true, composed: true }));

  it.each(circles)('%s: opens its entity by default, and hands toggle and perform-action to Home Assistant', async (kind, entity, withActions) => {
    const plain = await mount(withActions({}));
    const seen = events(plain);
    press(all(plain, `[data-node="${kind}"]`)[0], 'click');
    expect(seen).toEqual([['hass-more-info', { entityId: entity }]]);
    document.body.innerHTML = '';

    const perform = { action: 'perform-action', perform_action: 'light.toggle', target: { entity_id: 'light.a' } };
    const el = await mount(withActions({ tap_action: { action: 'toggle' }, hold_action: perform, double_tap_action: { action: 'none' } }));
    const got = events(el);
    const node = all(el, `[data-node="${kind}"]`)[0];
    press(node, 'click');
    expect(got).toEqual([['hass-action', { action: 'tap', config: { entity, tap_action: { action: 'toggle' } } }]]);
    vi.useFakeTimers();
    press(node, 'pointerdown');
    vi.advanceTimersByTime(600);
    press(node, 'pointerup');
    press(node, 'click');
    expect(got).toHaveLength(2);
    expect(got[1][1].config.tap_action).toEqual(perform);
  });

  it('lets Home Assistant ask for a confirmation, and uses the entity named in the action', async () => {
    const tap_action = { action: 'toggle', entity: 'switch.a', confirmation: true } as const;
    const el = await mount({ ...config, grid: { ...config.grid, tap_action } });
    const seen = events(el);
    press(all(el, '[data-node="grid"]')[0], 'click');
    expect(seen).toEqual([['hass-action', { action: 'tap', config: { entity: 'switch.a', tap_action } }]]);
  });
});
