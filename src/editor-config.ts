import type { PowerUnit, ActionConfig, ActionsConfig, BankConfig, CardConfig, DeviceConfig, SecondaryInfoConfig } from './types';

/** Pure conversions between the YAML config and the flat data each ha-form edits. */

export type Rgb = [number, number, number];

export function hexToRgb(hex: string | undefined): Rgb | undefined {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex?.trim() ?? '');
  if (!m) return undefined;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
}

export function rgbToHex(rgb: number[] | undefined): string | undefined {
  if (!rgb || rgb.length !== 3) return undefined;
  return `#${rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
}

export function moveItem<T>(list: T[], i: number, delta: -1 | 1): T[] {
  const j = i + delta;
  if (j < 0 || j >= list.length) return [...list];
  const out = [...list];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

export function removeItem<T>(list: T[], i: number): T[] {
  return list.filter((_, k) => k !== i);
}

export function replaceItem<T>(list: T[], i: number, item: T): T[] {
  return list.map((v, k) => (k === i ? item : v));
}

/** Drops optional keys that are empty, so the YAML stays as short as the user wrote it. */
export function compact<T extends Record<string, unknown>>(o: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '' && v !== false),
  ) as Partial<T>;
}

/** Options that default to on: only an explicit `false` is kept in the YAML. */
export function offOnly<T extends Record<string, unknown>>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v === false)) as Partial<T>;
}

export type PowerMode = 'single' | 'split';

/** Fork: a section with its `power_unit` set, or removed for 'inherit' / undefined (the form's "same as …"). */
export function withUnit<T extends { power_unit?: PowerUnit }>(section: T, unit: string | undefined): T {
  const { power_unit: _old, ...rest } = section;
  return (unit === 'auto' || unit === 'W' || unit === 'kW' ? { ...rest, power_unit: unit } : rest) as T;
}

export interface GridForm { mode: PowerMode; entity?: string; consumption?: string; production?: string; invert?: boolean }

export function gridToForm(grid: CardConfig['grid'] | undefined): GridForm {
  const e = grid?.entity;
  const base = typeof e === 'object'
    ? { mode: 'split' as const, consumption: e.consumption, production: e.production }
    : { mode: 'single' as const, entity: e };
  return compact({ ...base, invert: grid?.invert }) as GridForm;
}

export function gridFromForm(f: GridForm): CardConfig['grid'] {
  const entity = f.mode === 'split'
    ? { consumption: f.consumption ?? '', production: f.production ?? '' }
    : f.entity ?? '';
  return { entity, ...compact({ invert: f.invert }) };
}

export interface BankForm {
  mode: PowerMode; power?: string; charge?: string; discharge?: string; soc?: string;
  name?: string; invert?: boolean;
  /** Energy counters (energy mode). */
  energy_charge?: string; energy_discharge?: string;
  /** The capacity is either typed in (kWh) or read from an entity. */
  capacity_mode?: 'value' | 'entity'; capacity?: number; capacity_entity?: string;
  /** Max: the charge at which the bank stops discharging. */
  min_soc?: number;
  /** Fork: 'inherit' (same as the battery), auto, W or kW. */
  power_unit?: string;
}

export function bankToForm(b: BankConfig): BankForm {
  const p = b.power;
  const power = typeof p === 'object'
    ? { mode: 'split' as const, charge: p.charge, discharge: p.discharge }
    : { mode: 'single' as const, power: p };
  const capacity = typeof b.capacity === 'string'
    ? { capacity_mode: 'entity' as const, capacity_entity: b.capacity }
    : { capacity_mode: 'value' as const, capacity: b.capacity };
  return compact({
    ...power, soc: b.soc, name: b.name, ...capacity, invert: b.invert, energy_charge: b.energy?.charge, energy_discharge: b.energy?.discharge,
    power_unit: b.power_unit, min_soc: b.min_soc,
  }) as BankForm;
}

export function bankFromForm(f: BankForm): BankConfig {
  const power = f.mode === 'split' ? { charge: f.charge ?? '', discharge: f.discharge ?? '' } : f.power ?? '';
  // An empty entity is kept, so the form stays on the sensor until one is picked.
  const capacity = f.capacity_mode === 'entity' ? { capacity: f.capacity_entity ?? '' } : compact({ capacity: f.capacity });
  const energy = f.energy_charge || f.energy_discharge ? { energy: { charge: f.energy_charge ?? '', discharge: f.energy_discharge ?? '' } } : {};
  return withUnit<BankConfig>({ power, soc: f.soc ?? '', ...compact({ name: f.name }), ...capacity, ...compact({ invert: f.invert }), ...energy, ...(f.min_soc ? { min_soc: f.min_soc } : {}) }, f.power_unit);
}

export const ACTION_KEYS = ['tap', 'hold', 'double_tap'] as const;

/** The three actions of a circle on their own, for carrying them over when a form that doesn't know them rebuilds its section. */
export function actionsOf(s: ActionsConfig | undefined): ActionsConfig {
  return compact({ tap_action: s?.tap_action, hold_action: s?.hold_action, double_tap_action: s?.double_tap_action });
}

/** Max: the actions as ha-form fields: `<key>_action` for Home Assistant's action selector, and `<key>_entity`, which that selector has no field for. */
export function actionsToForm(s: ActionsConfig | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of ACTION_KEYS) {
    const { entity, ...action } = (s?.[`${k}_action`] ?? {}) as { action?: string; entity?: string };
    if (action.action) out[`${k}_action`] = action;
    if (entity) out[`${k}_entity`] = entity;
  }
  return out;
}

/** The reverse. An entity only counts for "more info" and "toggle"; a tap that just opens the circle's own entity is the default, so it is left out. */
export function actionsFromForm(f: Record<string, unknown>): ActionsConfig {
  return compact(Object.fromEntries(ACTION_KEYS.map((k) => {
    const entity = (f[`${k}_entity`] as string | undefined) || undefined;
    const a = (f[`${k}_action`] ?? (k === 'tap' && entity ? { action: 'more-info' } : undefined)) as ActionConfig | undefined;
    if (!a || (k !== 'tap' && a.action === 'none')) return [`${k}_action`, undefined];
    if (a.action !== 'more-info' && a.action !== 'toggle') return [`${k}_action`, a];
    if (k === 'tap' && a.action === 'more-info' && !entity && !a.confirmation) return [`${k}_action`, undefined];
    return [`${k}_action`, { ...a, ...compact({ entity }) }];
  }))) as ActionsConfig;
}

export interface DeviceForm {
  entity?: string; name?: string; icon?: string; color?: Rgb; min_power?: number; parent?: string; energy?: string; min_energy?: number;
  secondary_entity?: string; secondary_unit?: string; secondary_decimals?: number;
  /** Fork: 'inherit' (same as consumers), auto, W or kW. */
  power_unit?: string;
  /** Max: 'inherit' (same as consumers), 'show' or 'hide' while the device draws nothing. */
  show_idle?: string;
}

/** Max: a secondary value as the flat form fields shared by devices and the grid, solar and home circles. */
export interface SecondaryForm { secondary_entity?: string; secondary_unit?: string; secondary_decimals?: number }

export function secondaryToForm(s: SecondaryInfoConfig | undefined): SecondaryForm {
  return compact({ secondary_entity: s?.entity, secondary_unit: s?.unit_of_measurement, secondary_decimals: s?.decimals }) as SecondaryForm;
}

/** The unit and decimals only count with an entity; without one there is no secondary value. */
export function secondaryFromForm(f: SecondaryForm): SecondaryInfoConfig | undefined {
  if (!f.secondary_entity) return undefined;
  return {
    entity: f.secondary_entity,
    ...compact({ unit_of_measurement: f.secondary_unit }),
    ...(typeof f.secondary_decimals === 'number' ? { decimals: f.secondary_decimals } : {}),
  };
}

export function deviceToForm(d: DeviceConfig): DeviceForm {
  return compact({
    entity: d.entity, name: d.name, color: hexToRgb(d.color), icon: d.icon, min_power: d.min_power, parent: d.parent, energy: d.energy, min_energy: d.min_energy,
    ...secondaryToForm(d.secondary_info),
    power_unit: d.power_unit, show_idle: d.show_idle === undefined ? undefined : d.show_idle ? 'show' : 'hide',
  }) as DeviceForm;
}

export function deviceFromForm(f: DeviceForm): DeviceConfig {
  return withUnit<DeviceConfig>({
    entity: f.entity ?? '',
    ...compact({ name: f.name, color: rgbToHex(f.color), icon: f.icon, min_power: f.min_power, parent: f.parent, energy: f.energy, min_energy: f.min_energy }),
    // Fork: the secondary entity's fields fold into secondary_info.
    ...(f.secondary_entity ? { secondary_info: secondaryFromForm(f) } : {}),
    // Max: 'inherit' is stored as no show_idle at all.
    ...(f.show_idle === 'show' ? { show_idle: true } : f.show_idle === 'hide' ? { show_idle: false } : {}),
  }, f.power_unit);
}

/** Returns a copy of the config with one top-level section replaced, or removed when undefined. */
export function withSection<K extends keyof CardConfig>(config: CardConfig, key: K, value: CardConfig[K] | undefined): CardConfig {
  const out = { ...config };
  if (value === undefined) delete out[key];
  else out[key] = value;
  return out;
}
