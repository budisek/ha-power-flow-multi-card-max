import { css, html, LitElement, nothing, type TemplateResult } from 'lit';
import { property, state } from 'lit/decorators.js';
import {
  actionsFromForm, actionsOf, actionsToForm, bankFromForm, bankToForm, compact, deviceFromForm, deviceToForm, gridFromForm, gridToForm, moveItem, offOnly, removeItem,
  replaceItem, withSection, withUnit, ACTION_KEYS, type BankForm, type DeviceForm, type GridForm,
} from './editor-config';
import { secondaryFromForm, secondaryToForm } from './editor-config';
import { languageOf, translate, type Key } from './i18n';
import type { ActionsConfig, BankConfig, CardConfig, DeviceConfig, HassLike, SolarSourceConfig, SecondaryInfoConfig } from './types';

type Schema = Record<string, unknown> & { name: string };
type Data = Record<string, any>;

const MDI = {
  up: 'M13,20H11V8L5.5,13.5L4.08,12.08L12,4.16L19.92,12.08L18.5,13.5L13,8V20Z',
  down: 'M11,4H13V16L18.5,10.5L19.92,11.92L12,19.84L4.08,11.92L5.5,10.5L11,16V4Z',
  remove: 'M19,4H15.5L14.5,3H9.5L8.5,4H5V6H19M6,19A2,2 0 0,0 8,21H16A2,2 0 0,0 18,19V7H6V19Z',
  add: 'M19,13H13V19H11V13H5V11H11V5H13V11H19V13Z',
};

/** Colours handed to new consumers, so each one starts distinguishable. */
const PALETTE = ['#29b6f6', '#ef5350', '#ff7043', '#ab47bc', '#d4e157', '#26a69a', '#ec407a', '#7e57c2', '#ffca28', '#8d6e63'];


const sensor = { entity: { filter: { domain: 'sensor' } } };

function powerSchema(mode: string | undefined, single: Schema[], split: Schema[], t: (k: Key) => string): Schema[] {
  return [
    {
      name: 'mode',
      selector: { select: { mode: 'box', options: [{ value: 'single', label: t('single') }, { value: 'split', label: t('split') }] } },
    },
    ...(mode === 'split' ? split : single),
  ];
}

export class PowerFlowMultiCardEditor extends LitElement {
  @property({ attribute: false }) hass?: HassLike;
  @state() private config?: CardConfig;

  setConfig(config: CardConfig): void {
    this.config = config;
  }

  connectedCallback(): void {
    super.connectedCallback();
    void loadHaForm();
  }

  private t = (key: Key): string => translate(languageOf(this.hass), key);

  private emit(config: CardConfig): void {
    this.config = config;
    this.dispatchEvent(new CustomEvent('config-changed', { detail: { config }, bubbles: true, composed: true }));
  }

  private form(name: string, data: Data, schema: Schema[], onChange: (v: Data) => void, labels: Partial<Record<string, Key>> = {}): TemplateResult {
    return html`<ha-form
      data-form=${name}
      .hass=${this.hass}
      .data=${data}
      .schema=${schema}
      .computeLabel=${(s: Schema) => this.t(labels[s.name] ?? (s.name as Key))}
      .computeHelper=${(s: Schema) => (s.helper ? this.t(s.helper as Key) : undefined)}
      @value-changed=${(e: CustomEvent) => { e.stopPropagation(); onChange(e.detail.value ?? {}); }}
    ></ha-form>`;
  }

  private list<T>(key: string, items: T[], title: (item: T) => string, body: (item: T, i: number) => TemplateResult,
    onChange: (items: T[]) => void, create: () => T, titled = true): TemplateResult {
    const button = (action: keyof typeof MDI, i: number, disabled = false, fn: () => void) => html`<ha-icon-button
      data-list=${key} data-index=${i} data-action=${action} .label=${this.t(action)} .path=${MDI[action]}
      ?disabled=${disabled} @click=${fn}></ha-icon-button>`;
    return html`
      ${titled ? html`<div class="list-title">${this.t(key as Key)}</div>` : nothing}
      ${items.map((item, i) => html`<div class="item">
        <div class="item-header">
          <span>${i + 1}. ${title(item) || this.t('new_item')}</span>
          ${button('up', i, i === 0, () => onChange(moveItem(items, i, -1)))}
          ${button('down', i, i === items.length - 1, () => onChange(moveItem(items, i, 1)))}
          ${button('remove', i, false, () => onChange(removeItem(items, i)))}
        </div>
        ${body(item, i)}
      </div>`)}
      <button class="add" data-list=${key} data-action="add" @click=${() => onChange([...items, create()])}>
        <ha-svg-icon .path=${MDI.add}></ha-svg-icon>${this.t('add')}
      </button>`;
  }

  private name(entity: string | undefined, name: string | undefined): string {
    return name || (entity && this.hass?.states[entity]?.attributes?.friendly_name) || entity || '';
  }

  private panel(key: Key, icon: string, content: TemplateResult): TemplateResult {
    return html`<ha-expansion-panel outlined .header=${this.t(key)} data-panel=${key}>
      <ha-icon slot="leading-icon" .icon=${icon}></ha-icon>
      <div class="content">${content}</div>
    </ha-expansion-panel>`;
  }

  /** A collapsed panel inside a section, for the parts that are seldom edited. */
  private subPanel(key: string, header: string, content: TemplateResult): TemplateResult {
    return html`<ha-expansion-panel outlined .header=${header} data-panel=${key}>
      <div class="content">${content}</div>
    </ha-expansion-panel>`;
  }

  protected render() {
    const cfg = this.config;
    if (!cfg) return nothing;
    const t = this.t;
    // Fork: a power-unit select; `inherit` (stored as no power_unit) follows the circle's group or the card.
    const unitSelect = (inherit?: Key) => ({ select: { mode: 'dropdown', options: [
      ...(inherit ? [{ value: 'inherit', label: t(inherit) }] : []),
      { value: 'auto', label: t('unit_auto') }, { value: 'W', label: 'W' }, { value: 'kW', label: 'kW' }] } });
    const solar: NonNullable<CardConfig['solar']> = cfg.solar ?? { sources: [] };
    const sources = solar.sources ?? [];
    const banks = cfg.battery?.banks ?? [];
    const consumers = cfg.consumers ?? { devices: [] };
    const devices = consumers.devices ?? [];
    const { devices: _d, ...settings } = consumers;
    // Energy fields show only in energy mode; their values stay in the config either way.
    const energyMode = cfg.mode === 'energy';
    const energyField = (name: string, helper = 'h_energy'): Schema[] => (energyMode ? [{ name, selector: sensor, helper }] : []);
    // Max: today's self-sufficiency needs the counters of the main circles in power mode too.
    const mainEnergy = energyMode || cfg.home?.self_sufficiency === 'today';
    const mainEnergyField = (name: string, helper = 'h_energy'): Schema[] => (mainEnergy ? [{ name, selector: sensor, helper }] : []);
    const kwh = { number: { min: 0, step: 0.01, mode: 'box', unit_of_measurement: 'kWh' } };

    const setSolar = (patch: { entity?: string; energy?: string; sources?: SolarSourceConfig[]; show_idle_sources?: boolean; name_inside?: boolean; show_name?: boolean; name?: string; secondary_info?: SecondaryInfoConfig; peak_power?: number } & ActionsConfig) => {
      const next = {
        ...actionsOf(solar), peak_power: solar.peak_power,
        entity: solar.entity, energy: solar.energy, sources, show_idle_sources: solar.show_idle_sources, name_inside: solar.name_inside, show_name: solar.show_name,
        power_unit: solar.power_unit, name: solar.name, secondary_info: solar.secondary_info, ...patch,
      };
      const list = next.sources ?? [];
      this.emit(withSection(cfg, 'solar', next.entity || next.energy || list.length
        ? {
          ...compact({ entity: next.entity, energy: next.energy, peak_power: next.peak_power || undefined, show_idle_sources: next.show_idle_sources, power_unit: next.power_unit, name: next.name, secondary_info: next.secondary_info }),
          ...offOnly({ show_name: next.show_name, name_inside: next.name_inside }), ...actionsOf(next), sources: list,
        }
        : undefined));
    };
    const setBattery = (patch: Partial<NonNullable<CardConfig['battery']>>) => {
      const b = cfg.battery;
      const next = {
        banks, name_inside: b?.name_inside, show_name: b?.show_name, grid_link: b?.grid_link,
        show_time: b?.show_time, show_bank_names: b?.show_bank_names, bank_names_inside: b?.bank_names_inside, soc_entity: b?.soc_entity, power_unit: b?.power_unit, name: b?.name,
        tap_action: b?.tap_action, hold_action: b?.hold_action, double_tap_action: b?.double_tap_action, ...patch,
      };
      this.emit(withSection(cfg, 'battery', next.banks.length
        ? { banks: next.banks, ...offOnly({ show_name: next.show_name, name_inside: next.name_inside, grid_link: next.grid_link, show_bank_names: next.show_bank_names }),
          ...(next.show_time ? { show_time: true } : {}), ...(next.bank_names_inside ? { bank_names_inside: true } : {}), ...compact({ soc_entity: next.soc_entity, power_unit: next.power_unit, name: next.name }),
          ...actionsOf(next) }
        : undefined));
    };
    const setBanks = (list: BankConfig[]) => setBattery({ banks: list });
    /**
     * Max: a collapsed panel with the three actions of one circle, picked with Home Assistant's own selector.
     * Next to "more info" and "toggle" there is a field for another entity than the circle's own.
     */
    const actionPanel = (name: string, source: ActionsConfig | undefined, set: (a: ActionsConfig) => void): TemplateResult => {
      const data = actionsToForm(source);
      const labels: Partial<Record<string, Key>> = {};
      const schema: Schema[] = ACTION_KEYS.flatMap((k) => {
        labels[`${k}_action`] = k;
        labels[`${k}_entity`] = 'entity';
        // A tap opens the circle's entity unless told otherwise; hold and double tap do nothing.
        const fallback = k === 'tap' ? 'more-info' : 'none';
        const action = (data[`${k}_action`] as { action?: string } | undefined)?.action ?? fallback;
        return [
          { name: `${k}_action`, selector: { ui_action: { default_action: fallback } } },
          ...(action === 'more-info' || action === 'toggle' ? [{ name: `${k}_entity`, selector: { entity: {} }, helper: 'h_action_entity' }] : []),
        ];
      });
      return this.subPanel(name, t('actions'), this.form(name, data, schema, (v) => set({ tap_action: undefined, hold_action: undefined, double_tap_action: undefined, ...actionsFromForm(v) }), labels));
    };
    /** A bank: its entities, then its own actions in a collapsed panel. The entity form knows nothing of the actions, so they are carried over. */
    const bankBody = (b: BankConfig, i: number): TemplateResult => {
      // Fork: an unset unit shows as "same as the battery".
      const f = { ...bankToForm(b), power_unit: b.power_unit ?? 'inherit' };
      return html`
        ${this.form(`bank-${i}`, f, bankSchema(f), (v) => setBanks(replaceItem(banks, i, { ...bankFromForm(v as BankForm), ...actionsOf(b) })))}
        ${actionPanel(`bank-${i}-actions`, b, (x) => setBanks(replaceItem(banks, i, compact({ ...b, ...x }) as unknown as BankConfig)))}`;
    };
    /** The grid entity form knows nothing of the name options, so they are carried over here. */
    const setGrid = (next: CardConfig['grid']) => {
      // Read the latest config: two changes can land before the next render.
      const current = this.config ?? cfg;
      const { show_name, name_inside, energy, power_unit, name, secondary_info, ...rest } = {
        ...actionsOf(current.grid), price: current.grid?.price, outage: current.grid?.outage,
        name: current.grid?.name, secondary_info: current.grid?.secondary_info,
        show_name: current.grid?.show_name, name_inside: current.grid?.name_inside, energy: current.grid?.energy, power_unit: current.grid?.power_unit, ...next,
      };
      this.emit(withSection(current, 'grid', { ...(compact(rest) as typeof rest), ...(energy ? { energy } : {}), ...offOnly({ show_name, name_inside }), ...compact({ power_unit, name, secondary_info }) }));
    };
    const setConsumers = (s: Data, list: DeviceConfig[]) => {
      const { show_name, name_inside, show_percent, ...rest } = s;
      const kept = { ...compact(rest), ...offOnly({ show_name, name_inside, show_percent }) };
      this.emit(withSection(cfg, 'consumers', list.length || Object.keys(kept).length ? { ...kept, devices: list } : undefined));
    };

    // Max: the cost and the outage of the grid (grid-extras.ts).
    const { price, outage } = cfg.grid ?? {};
    const priceSensor = { entity: { filter: { domain: ['sensor', 'number', 'input_number'] } } };
    const textOnly = (o: Data): Data => Object.fromEntries(Object.entries(o).filter(([, x]) => typeof x === 'string'));

    const grid = gridToForm(cfg.grid);
    const gridSchema = powerSchema(grid.mode, [{ name: 'entity', selector: sensor, helper: 'h_grid' }],
      [{ name: 'consumption', selector: sensor }, { name: 'production', selector: sensor }], t)
      .concat({ name: 'invert', selector: { boolean: {} } });

    const bankSchema = (f: BankForm): Schema[] => [
      { name: 'name', selector: { text: {} }, helper: 'h_bank_name' },
      ...powerSchema(f.mode, [{ name: 'power', selector: sensor, helper: 'h_power' }],
        [{ name: 'charge', selector: sensor }, { name: 'discharge', selector: sensor }], t),
      { name: 'soc', selector: sensor },
      {
        name: 'capacity_mode',
        selector: { select: { mode: 'box', options: [{ value: 'value', label: t('cap_value') }, { value: 'entity', label: t('cap_sensor') }] } },
      },
      f.capacity_mode === 'entity'
        ? { name: 'capacity_entity', selector: { entity: { filter: { domain: ['sensor', 'number', 'input_number'] } } }, helper: 'h_capacity_entity' }
        : { name: 'capacity', selector: { number: { min: 0, step: 0.1, mode: 'box', unit_of_measurement: 'kWh' } } },
      ...(cfg.battery?.show_time ? [{ name: 'min_soc', selector: { number: { min: 0, max: 100, mode: 'box', unit_of_measurement: '%' } }, helper: 'h_min_soc' }] : []),
      { name: 'invert', selector: { boolean: {} } },
      { name: 'power_unit', selector: unitSelect('unit_inherit_battery') },
      ...mainEnergyField('energy_charge'), ...mainEnergyField('energy_discharge'),
    ];
    const deviceSchema: Schema[] = [
      { name: 'entity', selector: sensor },
      { name: 'name', selector: { text: {} } },
      { name: 'icon', selector: { icon: {} } },
      { name: 'color', selector: { color_rgb: {} } },
      { name: 'min_power', selector: { number: { min: 0, mode: 'box', unit_of_measurement: 'W' } }, helper: 'h_device_min' },
      ...energyField('energy'),
      ...(energyMode ? [{ name: 'min_energy', selector: kwh, helper: 'h_device_min_energy' }] : []),
      { name: 'secondary_entity', selector: { entity: {} }, helper: 'h_secondary_entity' },
      { name: 'secondary_unit', selector: { text: {} }, helper: 'h_secondary_unit' },
      { name: 'secondary_decimals', selector: { number: { min: 0, max: 6, mode: 'box' } }, helper: 'h_secondary_decimals' },
      { name: 'power_unit', selector: unitSelect('unit_inherit_consumers') },
      // Max: whether this one device stays on the card while it draws nothing (idle.ts).
      { name: 'show_idle', selector: { select: { mode: 'dropdown', options: [
        { value: 'inherit', label: t('idle_inherit') }, { value: 'show', label: t('idle_show') }, { value: 'hide', label: t('idle_hide') }] } } },
    ];
    // A child can hang from any other top-level device (one level only).
    const withParent = (d: DeviceConfig): Schema[] => [...deviceSchema, {
      name: 'parent',
      selector: { entity: { include_entities: devices.filter((o) => o.entity && o.entity !== d.entity && !o.parent).map((o) => o.entity) } },
      helper: 'h_parent',
    }];
    const number = (min: number, max: number | undefined, unit: string) =>
      ({ number: { min, ...(max === undefined ? {} : { max }), mode: 'box', unit_of_measurement: unit } });
    const consumerSchema: Schema[] = [
      { name: 'columns', selector: number(1, 6, ''), helper: 'h_columns' },
      { name: 'max_visible', selector: number(0, 20, '') },
      { name: 'min_power', selector: number(0, undefined, 'W'), helper: 'h_min_power' },
      ...(energyMode ? [{ name: 'min_energy', selector: kwh, helper: 'h_min_energy' }] : []),
      { name: 'fixed_order', selector: { boolean: {} }, helper: 'h_fixed_order' },
      { name: 'sort_margin', selector: number(0, 100, '%'), helper: 'h_sort' },
      { name: 'sort_hold', selector: number(0, 600, 's') },
      { name: 'show_name', selector: { boolean: {} }, helper: 'h_show_names' },
      { name: 'name_inside', selector: { boolean: {} }, helper: 'h_name_inside' },
      { name: 'show_percent', selector: { boolean: {} }, helper: 'h_percent' },
      { name: 'show_idle', selector: { boolean: {} }, helper: 'h_show_idle_consumers' },
      ...(consumers.show_idle || devices.some((d) => d.show_idle) ? [{ name: 'show_zero', selector: { boolean: {} }, helper: 'h_show_zero' }] : []),
      { name: 'full_size', selector: { boolean: {} }, helper: 'h_full_size' },
      { name: 'show_other', selector: { boolean: {} }, helper: 'h_show_other' },
      ...(consumers.show_other ? [{ name: 'other_name', selector: { text: {} } }] : []),
    ];
    const nameOptions: Schema[] = [{ name: 'name', selector: { text: {} }, helper: 'h_circle_name' }, { name: 'show_name', selector: { boolean: {} } }, { name: 'name_inside', selector: { boolean: {} } }];
    const nameLabels = { name: 'name', show_name: 'show_name', name_inside: 'name_inside_one' } as const;
    // Max: a secondary value on the grid, solar and home circles (circle-info.ts); its unit and decimals show once it is set.
    const secondaryFields = (info: SecondaryInfoConfig | undefined): Schema[] => [
      { name: 'secondary_entity', selector: { entity: {} }, helper: 'h_secondary_circle' },
      ...(info?.entity ? [{ name: 'secondary_unit', selector: { text: {} }, helper: 'h_secondary_unit' },
        { name: 'secondary_decimals', selector: { number: { min: 0, max: 6, mode: 'box' } }, helper: 'h_secondary_decimals' }] : []),
    ];

    const layoutSchema: Schema[] = [{ name: 'layout', selector: { select: { mode: 'dropdown', options: [
      { value: 'horizontal', label: t('horizontal') }, { value: 'vertical', label: t('vertical') }] } }, helper: 'h_layout' },
      ...(cfg.layout === 'vertical' ? [{ name: 'solar_on_top', selector: { boolean: {} }, helper: 'h_solar_on_top' }] : []),
      { name: 'bold', selector: { boolean: {} } },
      { name: 'dim_idle_lines', selector: { boolean: {} } },
      { name: 'scale_lines', selector: { boolean: {} } },
      ...(energyMode ? [] : [{ name: 'zero_below', selector: number(0, undefined, 'W'), helper: 'h_zero_below' }]),
      { name: 'mode', selector: { select: { mode: 'box', options: [{ value: 'power', label: t('power') }, { value: 'energy', label: t('energy') }] } } },
      { name: 'link_dashboard', selector: { boolean: {} } }];
    const gridEnergy = compact({ consumption: cfg.grid?.energy?.consumption, production: cfg.grid?.energy?.production });

    return html`
      ${this.form('layout', { layout: cfg.layout ?? 'horizontal', ...(cfg.layout === 'vertical' ? { solar_on_top: cfg.solar_on_top === true } : {}), bold: !!cfg.bold, dim_idle_lines: cfg.dim_idle_lines !== false, scale_lines: cfg.scale_lines === true, zero_below: cfg.zero_below ?? 0, mode: cfg.mode ?? 'power', link_dashboard: !!cfg.link_dashboard },
        layoutSchema, (v) => {
          let next = this.config ?? cfg;
          next = withSection(next, 'layout', v.layout === 'vertical' ? 'vertical' : undefined);
          // Kept while the layout is horizontal, where the switch is hidden.
          if ('solar_on_top' in v) next = withSection(next, 'solar_on_top', v.solar_on_top ? true : undefined);
          next = withSection(next, 'bold', v.bold ? true : undefined);
          next = withSection(next, 'dim_idle_lines', v.dim_idle_lines === false ? false : undefined);
          next = withSection(next, 'scale_lines', v.scale_lines ? true : undefined);
          if ('zero_below' in v) next = withSection(next, 'zero_below', Number(v.zero_below) > 0 ? Number(v.zero_below) : undefined);
          next = withSection(next, 'mode', v.mode === 'energy' ? 'energy' : undefined);
          this.emit(withSection(next, 'link_dashboard', v.link_dashboard ? true : undefined));
        }, { mode: 'card_mode' })}
      ${this.panel('grid', 'mdi:transmission-tower', html`
        ${this.form('grid', grid, gridSchema, (v) => setGrid(gridFromForm(v as GridForm)), { entity: 'grid_entity' })}
        ${mainEnergy ? this.form('grid-energy', gridEnergy, [...mainEnergyField('consumption'), ...mainEnergyField('production')],
          (v) => setGrid({ ...(this.config ?? cfg).grid, energy: v.consumption || v.production
            ? { consumption: v.consumption ?? '', production: v.production ?? '' } : undefined }),
          { consumption: 'energy_import', production: 'energy_export' }) : nothing}
        ${this.form('grid-name', { ...compact({ name: cfg.grid?.name }), show_name: cfg.grid?.show_name !== false, name_inside: cfg.grid?.name_inside !== false, ...secondaryToForm(cfg.grid?.secondary_info) },
          [...nameOptions, ...secondaryFields(cfg.grid?.secondary_info)],
          (v) => setGrid({ ...(this.config ?? cfg).grid, name: v.name as string | undefined, show_name: v.show_name as boolean, name_inside: v.name_inside as boolean, secondary_info: secondaryFromForm(v) }), nameLabels)}
        ${energyMode ? nothing : this.subPanel('grid-price', t('cost'), this.form('grid-price', textOnly({ price_buy: price?.buy, price_sell: price?.sell }),
          [{ name: 'price_buy', selector: priceSensor, helper: 'h_price' }, { name: 'price_sell', selector: priceSensor }],
          (v) => {
            // A plain number from the YAML has no field here, so it stays until a sensor is picked.
            const keep = (now: unknown, old: string | number | undefined) => (now as string | undefined) || (typeof old === 'number' ? old : undefined);
            const next = compact({ buy: keep(v.price_buy, price?.buy), sell: keep(v.price_sell, price?.sell) });
            setGrid({ ...(this.config ?? cfg).grid, price: Object.keys(next).length ? next : undefined });
          }))}
        ${this.subPanel('grid-outage', t('outage'), this.form('grid-outage', compact({ entity: outage?.entity, outage_state: outage?.state, outage_below: outage?.below }),
          [{ name: 'entity', selector: { entity: {} }, helper: 'h_outage' }, { name: 'outage_state', selector: { text: {} }, helper: 'h_outage_state' }, { name: 'outage_below', selector: { number: { mode: 'box', step: 'any' } } }],
          (v) => setGrid({ ...(this.config ?? cfg).grid, outage: v.entity
            ? { entity: v.entity as string, ...compact({ state: v.outage_state as string | undefined }), ...(typeof v.outage_below === 'number' ? { below: v.outage_below } : {}) } : undefined })))}
        ${actionPanel('grid-actions', cfg.grid, (x) => setGrid({ ...(this.config ?? cfg).grid, ...x }))}
        ${this.form('low_carbon', {
          ...compact({ entity: cfg.low_carbon?.entity, name: cfg.low_carbon?.name }), display: cfg.low_carbon?.display ?? 'power',
          show_name: cfg.low_carbon?.show_name !== false, name_inside: cfg.low_carbon?.name_inside !== false,
        }, [{ name: 'entity', selector: sensor },
          { name: 'display', selector: { select: { mode: 'dropdown', options: [{ value: 'power', label: t('power') }, { value: 'percentage', label: t('display_percentage') }] } } }, ...nameOptions],
          (v) => this.emit(withSection(this.config ?? cfg, 'low_carbon', v.entity
            ? { entity: v.entity as string, ...offOnly({ show_name: v.show_name as boolean | undefined, name_inside: v.name_inside as boolean | undefined }),
              ...compact({ power_unit: (this.config ?? cfg).low_carbon?.power_unit, name: v.name as string | undefined }),
              ...(v.display === 'percentage' ? { display: 'percentage' as const } : {}), ...actionsOf((this.config ?? cfg).low_carbon) }
            : undefined)), { entity: 'fossil', ...nameLabels })}
        ${cfg.low_carbon ? actionPanel('low_carbon-actions', cfg.low_carbon, (x) => this.emit(withSection(cfg, 'low_carbon', compact({ ...cfg.low_carbon, ...x }) as CardConfig['low_carbon']))) : nothing}`)}

      ${this.panel('solar', 'mdi:solar-power', html`
        ${this.form('solar', {
          ...compact({ entity: solar.entity, energy: solar.energy, peak_power: solar.peak_power, show_idle_sources: solar.show_idle_sources, name: solar.name }),
          show_name: solar.show_name !== false, name_inside: solar.name_inside !== false, ...secondaryToForm(solar.secondary_info),
        }, [{ name: 'entity', selector: sensor, helper: 'h_solar' }, ...mainEnergyField('energy', 'h_solar'),
          // Max: the share of the peak power needs the power right now, so energy mode has no use for it.
          ...(energyMode ? [] : [{ name: 'peak_power', selector: { number: { min: 0, step: 0.01, mode: 'box', unit_of_measurement: 'kWp' } }, helper: 'h_peak_power' }]),
          { name: 'show_idle_sources', selector: { boolean: {} }, helper: 'h_idle' }, ...nameOptions, ...secondaryFields(solar.secondary_info)],
          (v) => setSolar({ entity: v.entity, energy: v.energy, peak_power: v.peak_power, show_idle_sources: v.show_idle_sources, show_name: v.show_name, name_inside: v.name_inside,
            name: v.name, secondary_info: secondaryFromForm(v) }),
          { entity: 'solar_total', energy: 'solar_energy', show_idle_sources: 'show_idle', ...nameLabels })}
        ${cfg.solar ? actionPanel('solar-actions', solar, setSolar) : nothing}
        ${this.list<SolarSourceConfig>('sources', sources, (s) => this.name(s.entity, s.name),
          (s, i) => html`${this.form(`source-${i}`, compact({ entity: s.entity, name: s.name, icon: s.icon, energy: s.energy }), [...deviceSchema.slice(0, 3), ...energyField('energy')],
            (v) => setSolar({ sources: replaceItem(sources, i, { entity: v.entity ?? '', ...compact({ name: v.name, icon: v.icon, energy: v.energy }), ...actionsOf(s) }) }))}
            ${actionPanel(`source-${i}-actions`, s, (x) => setSolar({ sources: replaceItem(sources, i, compact({ ...s, ...x }) as unknown as SolarSourceConfig) }))}`,
          (list) => setSolar({ sources: list }), () => ({ entity: '' }))}`)}

      ${this.panel('battery', 'mdi:battery-high', html`
        ${this.form('battery', {
          show_name: cfg.battery?.show_name !== false, name_inside: cfg.battery?.name_inside !== false, grid_link: cfg.battery?.grid_link !== false,
          show_bank_names: cfg.battery?.show_bank_names !== false, bank_names_inside: cfg.battery?.bank_names_inside === true, show_time: cfg.battery?.show_time === true,
          ...compact({ soc_entity: cfg.battery?.soc_entity, name: cfg.battery?.name }),
        }, [...nameOptions, { name: 'soc_entity', selector: { entity: {} }, helper: 'h_soc_entity' }, { name: 'grid_link', selector: { boolean: {} }, helper: 'h_grid_link' },
          ...(energyMode ? [] : [{ name: 'show_time', selector: { boolean: {} }, helper: 'h_show_time' }]),
          { name: 'show_bank_names', selector: { boolean: {} }, helper: 'h_show_bank_names' },
          ...(cfg.battery?.show_bank_names !== false ? [{ name: 'bank_names_inside', selector: { boolean: {} }, helper: 'h_bank_names_inside' }] : [])],
          (v) => setBattery({ name: v.name, show_name: v.show_name, name_inside: v.name_inside, grid_link: v.grid_link,
            show_time: v.show_time, show_bank_names: v.show_bank_names, bank_names_inside: v.bank_names_inside ?? cfg.battery?.bank_names_inside, soc_entity: v.soc_entity }), nameLabels)}
        ${this.subPanel('banks', `${t('banks')} (${banks.length})`, this.list<BankConfig>('banks', banks,
          (b) => b.name || (typeof b.power === 'string' ? this.name(b.power, undefined) : ''),
          bankBody, setBanks, () => ({ power: '', soc: '' }), false))}
        ${banks.length ? actionPanel('battery-actions', cfg.battery, setBattery) : nothing}`)}

      ${this.panel('home', 'mdi:home', html`${this.form('home', {
        ...compact({ entity: cfg.home?.entity, energy: cfg.home?.energy }), show_consumers: cfg.home?.show_consumers !== false,
        subtract_consumers: cfg.home?.subtract_consumers === true, consumers_in_main_ring: cfg.home?.consumers_in_main_ring === true,
        self_sufficiency: cfg.home?.self_sufficiency ?? 'hide', ...secondaryToForm(cfg.home?.secondary_info),
      },
        [{ name: 'entity', selector: sensor, helper: 'h_home' }, ...mainEnergyField('energy', 'h_home'),
          { name: 'self_sufficiency', selector: { select: { mode: 'dropdown', options: [
            { value: 'hide', label: t('idle_hide') }, { value: 'now', label: t('now') }, { value: 'today', label: t('today') }] } }, helper: 'h_self_sufficiency' },
          { name: 'show_consumers', selector: { boolean: {} }, helper: 'h_show_consumers' },
          { name: 'consumers_in_main_ring', selector: { boolean: {} }, helper: 'h_consumers_in_main_ring' },
          { name: 'subtract_consumers', selector: { boolean: {} }, helper: 'h_subtract_consumers' },
          ...secondaryFields(cfg.home?.secondary_info)],
        (v) => {
          const home = {
            ...compact({ entity: v.entity as string | undefined, energy: v.energy as string | undefined }),
            ...offOnly({ show_consumers: v.show_consumers as boolean | undefined }),
            ...(v.self_sufficiency === 'now' || v.self_sufficiency === 'today' ? { self_sufficiency: v.self_sufficiency as 'now' | 'today' } : {}),
            ...(v.subtract_consumers ? { subtract_consumers: true } : {}),
            ...(v.consumers_in_main_ring ? { consumers_in_main_ring: true } : {}),
            ...compact({ power_unit: (this.config ?? cfg).home?.power_unit, secondary_info: secondaryFromForm(v) }), ...actionsOf(cfg.home),
          };
          this.emit(withSection(cfg, 'home', Object.keys(home).length ? home : undefined));
        }, { entity: 'home_entity', energy: 'home_energy' })}
        ${actionPanel('home-actions', cfg.home, (x) => {
          const home = compact({ ...cfg.home, ...x });
          this.emit(withSection(cfg, 'home', Object.keys(home).length ? home as CardConfig['home'] : undefined));
        })}`)}

      ${this.panel('consumers', 'mdi:power-plug', html`
        ${this.form('consumers', { ...settings, show_name: consumers.show_name !== false, name_inside: consumers.name_inside !== false, show_percent: consumers.show_percent !== false, show_idle: consumers.show_idle === true,
          fixed_order: consumers.fixed_order === true, show_zero: consumers.show_zero === true, full_size: consumers.full_size === true, show_other: consumers.show_other === true },
          consumerSchema, (v) => setConsumers(v, devices), { show_name: 'show_names', show_idle: 'show_idle_consumers' })}
        ${this.list<DeviceConfig>('devices', devices, (d) => this.name(d.entity, d.name),
          (d, i) => html`${this.form(`device-${i}`, { show_idle: 'inherit', ...deviceToForm(d), power_unit: d.power_unit ?? 'inherit' }, withParent(d),
            (v) => setConsumers(settings, replaceItem(devices, i, { ...deviceFromForm(v as DeviceForm), ...actionsOf(d) })), { show_idle: 'show_idle_device' })}
            ${actionPanel(`device-${i}-actions`, d, (x) => setConsumers(settings, replaceItem(devices, i, compact({ ...d, ...x }) as unknown as DeviceConfig)))}`,
          (list) => setConsumers(settings, list), () => ({ entity: '', color: PALETTE[devices.length % PALETTE.length] }))}`)}

      ${this.panel('units', 'mdi:flash', this.unitsForm(cfg, unitSelect))}
    `;
  }

  /** Fork: one select per main circle; banks and consumers also have their own in their forms. */
  private unitsForm(cfg: CardConfig, unitSelect: (inherit?: Key) => Record<string, unknown>): TemplateResult {
    const own = (u: string | undefined) => u ?? 'inherit';
    const rows: [string, boolean, string | undefined][] = [
      ['grid', true, cfg.grid?.power_unit], ['low_carbon', !!cfg.low_carbon, cfg.low_carbon?.power_unit],
      ['solar', !!cfg.solar, cfg.solar?.power_unit], ['battery', !!cfg.battery, cfg.battery?.power_unit],
      ['home', true, cfg.home?.power_unit], ['consumers', !!cfg.consumers, cfg.consumers?.power_unit],
    ];
    const shown = rows.filter(([, on]) => on);
    const data = { card: cfg.power_unit ?? 'auto', ...Object.fromEntries(shown.map(([k, , u]) => [k, own(u)])) };
    const schema: Schema[] = [
      { name: 'card', selector: unitSelect(), helper: 'h_unit_card' },
      ...shown.map(([k]) => ({ name: k, selector: unitSelect('unit_inherit_card') })),
    ];
    const labels = Object.fromEntries([['card', 'unit_card'], ...shown.map(([k]) => [k, k === 'solar' || k === 'battery' ? `unit_${k}` : k])]) as Partial<Record<string, Key>>;
    return this.form('units', data, schema, (v) => {
      let next = this.config ?? cfg;
      next = withSection(next, 'power_unit', v.card === 'W' || v.card === 'kW' ? v.card : undefined);
      next = withSection(next, 'grid', withUnit(next.grid, v.grid));
      if (next.low_carbon) next = withSection(next, 'low_carbon', withUnit(next.low_carbon, v.low_carbon));
      if (next.solar) next = withSection(next, 'solar', withUnit(next.solar, v.solar));
      if (next.battery) next = withSection(next, 'battery', withUnit(next.battery, v.battery));
      if (next.consumers) next = withSection(next, 'consumers', withUnit(next.consumers, v.consumers));
      const home = withUnit(next.home ?? {}, v.home);
      next = withSection(next, 'home', Object.keys(home).length ? home : undefined);
      this.emit(next);
    }, labels);
  }

  static styles = css`
    ha-expansion-panel {
      display: block;
      margin-bottom: 8px;
    }
    .content ha-expansion-panel {
      margin-bottom: 0;
    }
    .content {
      padding: 8px 0;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .list-title {
      font-weight: 500;
      margin-top: 4px;
    }
    .item {
      border: 1px solid var(--divider-color, #444);
      border-radius: 8px;
      padding: 4px 8px 8px;
    }
    .item ha-expansion-panel {
      margin-top: 8px;
    }
    .item-header {
      display: flex;
      align-items: center;
      gap: 0;
    }
    .item-header span {
      flex: 1;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .add {
      align-self: flex-start;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 6px 12px;
      border: 1px solid var(--primary-color, #03a9f4);
      border-radius: 18px;
      background: none;
      color: var(--primary-color, #03a9f4);
      font: inherit;
      cursor: pointer;
    }
  `;
}

/** ha-form is lazy-loaded by HA; opening a built-in card editor makes sure it is defined. */
async function loadHaForm(): Promise<void> {
  if (customElements.get('ha-form')) return;
  const load = (window as unknown as { loadCardHelpers?: () => Promise<any> }).loadCardHelpers;
  if (!load) return;
  try {
    const helpers = await load();
    const card = await helpers.createCardElement({ type: 'tile', entity: 'sun.sun' });
    await card.constructor.getConfigElement?.();
  } catch {
    // The editor still works once HA loads ha-form itself.
  }
}

if (!customElements.get('power-flow-multi-card-max-editor')) {
  customElements.define('power-flow-multi-card-max-editor', PowerFlowMultiCardEditor);
}
