import { afterEach, describe, expect, it } from 'vitest';
import '../src/power-flow-multi-card';
import { lowCarbonShares } from '../src/circle-info';
import { columnLayout, consumerSlots, NORMAL_R } from '../src/layout';
import { withOther } from '../src/other';
import { readState } from '../src/readings';
import type { CardConfig, DeviceConfig, HassLike, Readings } from '../src/types';

/** Max additions: the "other" circle, full-size columns, percentages, and names and values on the main circles. */

type El = HTMLElement & { hass: HassLike; setConfig(c: CardConfig): void; updateComplete: Promise<boolean> };
const st = (state: string, unit: string) => ({ state, attributes: { unit_of_measurement: unit } });
const states: HassLike['states'] = {
  'sensor.grid': st('1000', 'W'), 'sensor.pv': st('500', 'W'), 'sensor.bat': st('-200', 'W'), 'sensor.soc': st('20', '%'),
  'sensor.fossil': st('39.75', '%'), 'sensor.kwh': st('34.8', 'kWh'),
  'sensor.boiler': st('0.3', 'kW'), 'sensor.fridge': st('60', 'W'), 'sensor.child': st('20', 'W'), 'sensor.gone': st('unavailable', 'W'),
};
const devices: DeviceConfig[] = [
  { entity: 'sensor.boiler', name: 'Boiler' }, { entity: 'sensor.fridge', name: 'Fridge' },
  { entity: 'sensor.child', name: 'Child', parent: 'sensor.fridge' }, { entity: 'sensor.gone', name: 'Gone' },
];
const config = (consumers: object = {}, rest: Partial<CardConfig> = {}): CardConfig => ({
  type: 'custom:power-flow-multi-card-max', grid: { entity: 'sensor.grid' }, solar: { sources: [{ entity: 'sensor.pv' }] },
  battery: { banks: [{ power: 'sensor.bat', soc: 'sensor.soc' }] }, consumers: { devices, ...consumers }, ...rest,
});
async function mount(c: CardConfig, s = states, tag = 'power-flow-multi-card-max'): Promise<El> {
  const el = document.createElement(tag) as El;
  el.setConfig(c);
  el.hass = { states: s };
  document.body.appendChild(el);
  await el.updateComplete;
  return el;
}
const nodes = (el: El, kind: string) => Array.from(el.shadowRoot!.querySelectorAll(`[data-node="${kind}"]`));
const texts = (n: Element) => Array.from(n.querySelectorAll('text.value')).map((t) => t.textContent!.trim());
const titles = (el: El) => nodes(el, 'consumer').map((n) => n.querySelector('title')!.textContent);

afterEach(() => { document.body.innerHTML = ''; });

describe('the "other" circle', () => {
  it('is off by default', async () => {
    expect(titles(await mount(config()))).toEqual(['Boiler: 300 W', 'Fridge: 60 W']);
  });

  it('is the computed home less the top-level consumers; a child is already in its parent', async () => {
    // 1000 grid + 500 solar − 200 into the battery = 1300 W; less 300 and 60.
    const el = await mount(config({ show_other: true, other_name: 'Ostatní' }));
    expect(titles(el)).toEqual(['Ostatní: 940 W', 'Boiler: 300 W', 'Fridge: 60 W']);
    expect(texts(nodes(el, 'home')[0])).toEqual(['1.3 kW']);
  });

  it('opens nothing when tapped, and home still subtracts only the real consumers', async () => {
    const el = await mount(config({ show_other: true }, { home: { subtract_consumers: true } }));
    let opened = 0;
    el.addEventListener('hass-more-info', () => { opened++; });
    nodes(el, 'consumer')[0].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(opened).toBe(0);
    expect(texts(nodes(el, 'home')[0])).toEqual(['940 W']);
  });

  it('never goes below zero, and leaves the card at zero unless idle consumers stay', async () => {
    const s = { ...states, 'sensor.boiler': st('5', 'kW') };
    expect(titles(await mount(config({ show_other: true }), s))).toEqual(['Boiler: 5.0 kW', 'Fridge: 60 W']);
    document.body.innerHTML = '';
    expect(titles(await mount(config({ show_other: true, show_idle: true }), s))).toEqual(['Boiler: 5.0 kW', 'Fridge: 60 W', 'Gone: —', 'Other: 0 W']);
  });

  it('is unknown while the grid or a battery is, instead of a wrong figure', () => {
    for (const id of ['sensor.grid', 'sensor.bat']) {
      const c = config({ show_other: true });
      const r = withOther(readState({ states: { ...states, [id]: st('unavailable', 'W') } }, c), c);
      expect(r.consumers[r.consumers.length - 1]).toMatchObject({ name: 'Other', w: null });
    }
  });
});

describe('full_size', () => {
  it('keeps every column at full size without overlaps, and the drawing gets wider', async () => {
    expect(Math.min(...columnLayout(3).rs)).toBeLessThan(NORMAL_R);
    const slots = consumerSlots(11, 3, true);
    expect(slots).toHaveLength(11);
    expect(slots.every((s) => s.r === NORMAL_R)).toBe(true);
    slots.forEach((a, i) => slots.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.r + b.r)));
    const many = Array.from({ length: 11 }, (_, i) => ({ entity: `sensor.d${i}` }));
    const s = { ...states, ...Object.fromEntries(many.map((d, i) => [d.entity, st(String(100 + i * 50), 'W')])) };
    const el = await mount(config({ devices: many, columns: 3, max_visible: 11, full_size: true }), s);
    const width = Number(el.shadowRoot!.querySelector('svg')!.getAttribute('viewBox')!.split(' ')[2]);
    const right = Math.max(...nodes(el, 'consumer').map((n) => Number(n.querySelector('circle.bg')!.getAttribute('cx')) + NORMAL_R));
    expect(nodes(el, 'consumer')).toHaveLength(11);
    expect(width).toBeGreaterThan(right);
  });
});

describe('low_carbon.display: percentage', () => {
  it('shows the fossil share above and the low-carbon one below, adding up to 100', async () => {
    const el = await mount(config({}, { low_carbon: { entity: 'sensor.fossil', display: 'percentage', name: 'Nízkouhlíková' } }));
    expect(texts(nodes(el, 'low-carbon')[0])).toEqual(['CO₂ 40%', '60%', 'Nízkouhlíková']);
  });

  it('shows dashes while the share is unknown, and power by default', async () => {
    const off = { ...states, 'sensor.fossil': st('unavailable', '%') };
    expect(texts(nodes(await mount(config({}, { low_carbon: { entity: 'sensor.fossil', display: 'percentage' } }), off), 'low-carbon')[0])).toEqual(['CO₂ —', '—', 'Low-carbon']);
    document.body.innerHTML = '';
    expect(texts(nodes(await mount(config({}, { low_carbon: { entity: 'sensor.fossil' } })), 'low-carbon')[0])).toEqual(['603 W', 'Low-carbon']);
  });

  it("uses today's kWh in energy mode", () => {
    expect(lowCarbonShares({ gridImport: 10, lowCarbon: 6.04, fossilPct: 90 } as Readings, true)).toEqual({ fossil: 40, low: 60 });
    expect(lowCarbonShares({ gridImport: 0, lowCarbon: 0, fossilPct: 90 } as Readings, true)).toBeNull();
  });
});

describe('names and secondary values on the main circles', () => {
  const info = { entity: 'sensor.kwh', decimals: 0 };
  const named = config({}, {
    grid: { entity: 'sensor.grid', name: 'Síť', secondary_info: info },
    solar: { sources: [{ entity: 'sensor.pv' }], name: 'Solární', secondary_info: info },
    battery: { banks: [{ power: 'sensor.bat', soc: 'sensor.soc' }], name: 'Baterie' }, home: { secondary_info: info },
  });

  it('shows them', async () => {
    const el = await mount(named);
    expect(texts(nodes(el, 'grid')[0])).toEqual(['35 kWh', '← 0 W', '→ 1.0 kW', 'Síť']);
    expect(texts(nodes(el, 'solar')[0])).toEqual(['35 kWh', '500 W', 'Solární']);
    expect(texts(nodes(el, 'battery')[0])).toContain('Baterie');
    expect(texts(nodes(el, 'home')[0])).toEqual(['35 kWh', '1.3 kW']);
  });

  it('opens the secondary value from home when home has no entity', async () => {
    const el = await mount(named);
    const opened: string[] = [];
    el.addEventListener('hass-more-info', (e) => opened.push((e as CustomEvent).detail.entityId));
    nodes(el, 'home')[0].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(opened).toEqual(['sensor.kwh']);
  });

  it('survives changes made in the editor', async () => {
    const c = { ...named, low_carbon: { entity: 'sensor.fossil', name: 'Nízkouhlíková', display: 'percentage' as const } };
    const el = await mount(c, states, 'power-flow-multi-card-max-editor');
    const changes: CardConfig[] = [];
    el.addEventListener('config-changed', (e) => changes.push((e as CustomEvent).detail.config));
    const form = (name: string) => el.shadowRoot!.querySelector(`ha-form[data-form="${name}"]`) as HTMLElement & { data: Record<string, unknown> };
    // Sending every form back unchanged, as Home Assistant does with the untouched fields, must keep the config as it is.
    for (const name of ['grid', 'grid-name', 'low_carbon', 'solar', 'battery', 'home', 'consumers', 'device-0', 'bank-0']) {
      form(name).dispatchEvent(new CustomEvent('value-changed', { detail: { value: { ...form(name).data } } }));
      expect(changes[changes.length - 1], name).toEqual(c);
    }
    const send = (name: string, patch: object) => form(name).dispatchEvent(new CustomEvent('value-changed', { detail: { value: { ...form(name).data, ...patch } } }));
    send('consumers', { show_other: true, full_size: true, other_name: 'Ostatní' });
    expect(changes[changes.length - 1].consumers).toMatchObject({ show_other: true, full_size: true, other_name: 'Ostatní' });
    send('home', { secondary_entity: undefined });
    expect(changes[changes.length - 1].home).toBeUndefined();
  });
});
