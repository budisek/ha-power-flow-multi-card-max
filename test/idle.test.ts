import { afterEach, describe, expect, it } from 'vitest';
import '../src/power-flow-multi-card';
import { deviceFromForm, deviceToForm } from '../src/editor-config';
import { ConsumerRanker } from '../src/ranking';
import { INFO_PILL_R, smallFont } from '../src/secondary-info';
import type { CardConfig, DeviceConfig, HassLike } from '../src/types';

/** Max additions: consumers that stay on the card while idle, and secondary values on small circles. */

type Card = HTMLElement & { hass: HassLike; setConfig(c: CardConfig): void; updateComplete: Promise<boolean> };
const st = (state: string, unit: string) => ({ state, attributes: { unit_of_measurement: unit } });

const car: DeviceConfig = { entity: 'sensor.car', name: 'Car', secondary_info: { entity: 'sensor.car_soc' } };
const boiler: DeviceConfig = { entity: 'sensor.boiler', name: 'Boiler', min_power: 20, secondary_info: { entity: 'sensor.boiler_temp' } };
const fridge: DeviceConfig = { entity: 'sensor.fridge', name: 'Fridge' };
const states = {
  'sensor.grid': st('500', 'W'), 'sensor.home': st('500', 'W'),
  'sensor.car': st('0', 'kW'), 'sensor.car_soc': st('49', '%'),
  'sensor.boiler': st('8', 'W'), 'sensor.boiler_temp': st('61.4', '°C'),
  'sensor.fridge': st('47', 'W'),
};
const config = (devices: DeviceConfig[], extra = {}): CardConfig => ({
  type: 'custom:power-flow-multi-card-max', grid: { entity: 'sensor.grid' }, home: { entity: 'sensor.home' }, consumers: { devices, ...extra },
});

async function mount(c: CardConfig, s: HassLike['states'] = states): Promise<Card> {
  const el = document.createElement('power-flow-multi-card-max') as Card;
  el.setConfig(c);
  el.hass = { states: s };
  document.body.appendChild(el);
  await el.updateComplete;
  return el;
}
const nodes = (el: Card, kind = 'consumer') => Array.from(el.shadowRoot!.querySelectorAll(`[data-node="${kind}"]`));
const names = (el: Card, kind = 'consumer') => nodes(el, kind).map((n) => n.querySelector('title')!.textContent!.split(':')[0]);
const texts = (n: Element) => Array.from(n.querySelectorAll('text:not(.label)')).map((t) => t.textContent!.trim());
const radius = (n: Element) => Number(n.querySelector('circle.bg')!.getAttribute('r'));

afterEach(() => { document.body.innerHTML = ''; });

describe('show_idle on the card', () => {
  it('is off by default: a consumer that draws nothing leaves the card, as upstream', async () => {
    expect(names(await mount(config([car, boiler, fridge])))).toEqual(['Fridge']);
  });

  it('keeps every consumer, the idle ones after those that are on', async () => {
    const el = await mount(config([car, boiler, fridge], { show_idle: true }));
    expect(names(el)).toEqual(['Fridge', 'Boiler', 'Car']);
    expect(texts(nodes(el)[2])).toEqual(['49%', 'Car']);
    expect(texts(nodes(el)[1])).toEqual(['61.4 °C', '8 W', 'Boiler']);
  });

  it('leaves out the 0 W of an idle consumer, but not a dash, a small value or the only text of a small circle', async () => {
    const plain = { entity: 'sensor.car', name: 'Car' };
    const show = async (devices: DeviceConfig[], extra = {}, car = '0', kind = 'consumer') => {
      document.body.innerHTML = '';
      const all = nodes(await mount(config(devices, { show_idle: true, ...extra }), { ...states, 'sensor.car': st(car, 'W') }), kind);
      return texts(all[all.length - 1]);
    };
    expect(await show([fridge, car], { show_zero: true })).toEqual(['49%', '0 W', 'Car']);
    expect(await show([fridge, plain])).toEqual(['Car']);
    expect(await show([fridge, car], {}, '0.3')).toEqual(['49%', 'Car']);
    expect(await show([fridge, car], {}, '3')).toEqual(['49%', '3 W', 'Car']);
    expect(await show([fridge, { ...plain, parent: 'sensor.fridge' }], {}, '0', 'child')).toEqual(['0 W', '0%']);
  });

  it('keeps the order of the settings with fixed_order, whatever is on', async () => {
    const extra = { show_idle: true, fixed_order: true };
    const el = await mount(config([car, boiler, fridge], { ...extra, show_other: true }));
    expect(names(el)).toEqual(['Car', 'Boiler', 'Fridge', 'Other']);
    document.body.innerHTML = '';
    // When not all fit, the biggest ones are still the ones shown.
    expect(names(await mount(config([car, boiler, fridge], { ...extra, max_visible: 2 })))).toEqual(['Boiler', 'Fridge']);
  });

  it('dims only the idle ones and draws them without moving dots', async () => {
    const el = await mount(config([car, boiler, fridge], { show_idle: true }));
    expect(nodes(el).map((n) => n.hasAttribute('data-idle'))).toEqual([false, true, true]);
    const flows = Array.from(el.shadowRoot!.querySelectorAll('[data-flow="consumer"]'));
    expect(flows.map((p) => p.classList.contains('idle'))).toEqual([false, true, true]);
    // The boiler draws 8 W, but below its minimum of 20 W it counts as idle.
    expect(el.shadowRoot!.querySelectorAll('[data-dot^="consumer-"]')).toHaveLength(1);
  });

  it('can be set for one device, or turned off for one', async () => {
    expect(names(await mount(config([{ ...car, show_idle: true }, boiler, fridge])))).toEqual(['Fridge', 'Car']);
    document.body.innerHTML = '';
    expect(names(await mount(config([{ ...car, show_idle: false }, boiler, fridge], { show_idle: true })))).toEqual(['Fridge', 'Boiler']);
  });

  it('keeps an unavailable device too, with a dash and its secondary value', async () => {
    const el = await mount(config([car, fridge], { show_idle: true }), { ...states, 'sensor.car': st('unavailable', 'kW') });
    expect(names(el)).toEqual(['Fridge', 'Car']);
    expect(texts(nodes(el)[1])).toEqual(['49%', '—', 'Car']);
  });

  it('keeps an idle child pill on its parent, without a ring arc', async () => {
    const el = await mount(config([fridge, { ...car, parent: 'sensor.fridge' }], { show_idle: true }));
    expect(names(el, 'child')).toEqual(['Car']);
    expect(texts(nodes(el, 'child')[0])).toEqual(['49%']);
    expect(nodes(el, 'child')[0].hasAttribute('data-idle')).toBe(true);
    expect(el.shadowRoot!.querySelectorAll('[data-dot^="child-"]')).toHaveLength(0);
    expect(el.shadowRoot!.querySelectorAll('[data-ring="child"]')).toHaveLength(0);
  });

  it('gives the biggest consumers the places when there are more than fit', async () => {
    const el = await mount(config([car, boiler, fridge], { show_idle: true, max_visible: 1 }));
    expect(names(el)).toEqual(['Fridge']);
  });
});

describe('show_idle in the ranking', () => {
  const S = 1000;
  const mk = (maxVisible = 3) => new ConsumerRanker({ maxVisible, minPower: 5, marginPct: 10, holdMs: 30 * S, alwaysShown: new Set(['a', 'b', 'c']) });

  it('keeps the configured order among idle consumers and never drops them', () => {
    const r = mk();
    expect(r.update({ a: 0, b: 0, c: 0 }, 0)).toEqual(['a', 'b', 'c']);
    expect(r.update({ a: 0, b: 0, c: 0 }, 100 * S)).toEqual(['a', 'b', 'c']);
  });

  it('moves a consumer forward once it has been on for the hold time', () => {
    const r = mk();
    r.update({ a: 0, b: 0, c: 0 }, 0);
    expect(r.update({ a: 0, b: 0, c: 900 }, 10 * S)).toEqual(['a', 'b', 'c']);
    expect(r.update({ a: 0, b: 0, c: 900 }, 40 * S)).toEqual(['c', 'a', 'b']);
  });

  it('lets a consumer that is on take the place of an idle one when the card is full', () => {
    const r = mk(2);
    expect(r.update({ a: 0, b: 0, d: 0 }, 0)).toEqual(['a', 'b']);
    r.update({ a: 0, b: 0, d: 300 }, 10 * S);
    expect(r.update({ a: 0, b: 0, d: 300 }, 40 * S)).toEqual(['d', 'a']);
  });
});

describe('secondary value on small circles', () => {
  it('makes room for it on a child pill, above the power and the share', async () => {
    const el = await mount(config([fridge, { ...car, parent: 'sensor.fridge' }]), { ...states, 'sensor.car': st('12', 'W') });
    const child = nodes(el, 'child')[0];
    expect(radius(child)).toBe(INFO_PILL_R);
    expect(texts(child)).toEqual(['49%', '12 W', '26%']);
    expect(child.querySelector('title')!.textContent).toContain('Car: 12 W · 49%');
    // A tap on the value opens the car's charge.
    expect(child.querySelector('[data-tap-entity]')!.getAttribute('data-tap-entity')).toBe('sensor.car_soc');
  });

  it('leaves a child without one at its upstream size', async () => {
    const el = await mount(config([fridge, { entity: 'sensor.car', name: 'Car', parent: 'sensor.fridge' }]), { ...states, 'sensor.car': st('12', 'W') });
    expect(radius(nodes(el, 'child')[0])).toBe(16);
    expect(texts(nodes(el, 'child')[0])).toEqual(['12 W', '26%']);
  });

  it('keeps the value inside the ring of the children\'s shares on a full-size circle', async () => {
    const pool = { entity: 'sensor.fridge', name: 'Pool', secondary_info: { entity: 'sensor.boiler_temp' } };
    const el = await mount(config([pool, { entity: 'sensor.car', name: 'Car', parent: 'sensor.fridge' }]), { ...states, 'sensor.car': st('12', 'W') });
    expect(Number(nodes(el)[0].querySelector('text')!.getAttribute('font-size'))).toBeLessThan(11);
  });

  it('shrinks a long value so it stays inside the circle', () => {
    expect(smallFont('49%', 20, 8)).toBe(8);
    const size = smallFont('waiting f…', 20, 8);
    expect(size).toBeLessThan(8);
    expect(size * 0.55 * 10).toBeLessThanOrEqual(2 * Math.sqrt(18.5 ** 2 - 8 ** 2) + 0.001);
  });
});

describe('show_idle in the editor form', () => {
  it('switches it for all consumers and for one device', async () => {
    type Editor = Card & HTMLElement;
    const el = document.createElement('power-flow-multi-card-max-editor') as Editor;
    const changes: CardConfig[] = [];
    el.addEventListener('config-changed', (e) => changes.push((e as CustomEvent).detail.config));
    el.hass = { states: {} };
    el.setConfig(config([car]));
    document.body.appendChild(el);
    await el.updateComplete;
    const form = (name: string) => el.shadowRoot!.querySelector(`ha-form[data-form="${name}"]`) as HTMLElement & { data: Record<string, unknown> };
    const change = (name: string, patch: object) => form(name).dispatchEvent(new CustomEvent('value-changed', { detail: { value: { ...form(name).data, ...patch } } }));
    expect(form('consumers').data.show_idle).toBe(false);
    expect(form('device-0').data.show_idle).toBe('inherit');
    change('consumers', { show_idle: true });
    expect(changes[changes.length - 1].consumers).toMatchObject({ show_idle: true, devices: [car] });
    change('device-0', { show_idle: 'hide' });
    expect(changes[changes.length - 1].consumers!.devices[0]).toEqual({ ...car, show_idle: false });
  });

  it('round-trips per device; "same as consumers" leaves nothing in the YAML', () => {
    for (const show_idle of [true, false]) {
      const d = { entity: 'sensor.car', show_idle };
      expect(deviceFromForm(deviceToForm(d))).toEqual(d);
    }
    expect(deviceFromForm({ entity: 'sensor.car', show_idle: 'inherit' })).toEqual({ entity: 'sensor.car' });
  });
});
