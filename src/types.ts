export type PowerEntity = string | { consumption: string; production: string };
/** Fork: how power is shown: auto (W below 1 kW, kW above), always W, or always kW (power-units.ts). */
export type PowerUnit = 'auto' | 'W' | 'kW';
export type BankPower = string | { charge: string; discharge: string };
/** Energy counters (kWh): energy has no signed readings, so grid and banks always take two. */
export interface EnergyPair { consumption: string; production: string }
export interface BankEnergy { charge: string; discharge: string }

export interface SolarSourceConfig extends ActionsConfig { entity: string; name?: string; icon?: string; energy?: string }
/** capacity: kWh, or an entity that reports it (Wh, kWh or MWh). */
export interface BankConfig extends ActionsConfig { power: BankPower; soc: string; name?: string; capacity?: number | string; invert?: boolean; energy?: BankEnergy; power_unit?: PowerUnit;
  /** Max: the charge (%) at which the bank stops discharging, for `battery.show_time` (default 0). */
  min_soc?: number }
/** Fork: a second entity shown above a consumer's icon (e.g. a car's charge); unit and decimals optional. */
export interface SecondaryInfoConfig { entity: string; unit_of_measurement?: string; decimals?: number }
export interface DeviceConfig extends ActionsConfig {
  entity: string; name?: string; color?: string; icon?: string; min_power?: number; parent?: string; energy?: string; min_energy?: number;
  secondary_info?: SecondaryInfoConfig;
  power_unit?: PowerUnit;
  /** Max: stays on the card at 0 W or below its minimum; overrides `consumers.show_idle` (idle.ts). */
  show_idle?: boolean;
}

/**
 * What a tap, long press or double tap does: the Home Assistant actions. The card runs the first four itself.
 * Max: the others, and any action with a `confirmation`, are handed to Home Assistant (runAction).
 */
export type ActionConfig = (
  | { action: 'more-info'; entity?: string }
  | { action: 'navigate'; navigation_path: string }
  | { action: 'url'; url_path: string }
  | { action: 'none' }
  | { action: 'toggle'; entity?: string }
  | { action: 'perform-action'; perform_action: string; target?: Record<string, unknown>; data?: Record<string, unknown> }
  | { action: 'assist'; pipeline_id?: string; start_listening?: boolean }
) & { confirmation?: boolean | Record<string, unknown> };

/** The actions of one circle. Max: every circle takes them, not only the battery and its banks. */
export interface ActionsConfig { tap_action?: ActionConfig; hold_action?: ActionConfig; double_tap_action?: ActionConfig }

export interface ConsumersConfig {
  columns?: number;
  max_visible?: number;
  min_power?: number;
  /** Energy mode's min_power (kWh today). */
  min_energy?: number;
  sort_margin?: number;
  sort_hold?: number;
  /** Max: consumers stand in the order of `devices` instead of by their current power, the "other" circle last (default false). */
  fixed_order?: boolean;
  /** Consumer names (default true); when false a name only shows while hovering its circle. */
  show_name?: boolean;
  /** Name inside full-size circles (default true). */
  name_inside?: boolean;
  /** Child share as a percentage on each child pill (default true). */
  show_percent?: boolean;
  /** Fork: unit for consumers without their own. */
  power_unit?: PowerUnit;
  /** Max: consumers stay on the card while they draw nothing (default false; idle.ts). */
  show_idle?: boolean;
  /** Max: idle consumers keep their "0 W" (default false: only the secondary value, icon and name; idle.ts). */
  show_zero?: boolean;
  /** Max: a circle for the part of home no configured consumer covers (default false), and its name (other.ts). */
  show_other?: boolean;
  other_name?: string;
  /** Max: horizontal layout: every column keeps full-size circles and the drawing gets wider instead (default false). */
  full_size?: boolean;
  devices: DeviceConfig[];
}

export interface CardConfig {
  type: string;
  /** horizontal (default): consumers right of home; vertical: grid on top, consumers in rows below home. */
  layout?: 'horizontal' | 'vertical';
  /** power (default): instantaneous W; energy: today's kWh from the recorder statistics of the `energy` counters. */
  mode?: 'power' | 'energy';
  /** A link to the Energy dashboard (/energy) under the drawing. */
  link_dashboard?: boolean;
  /** All text in bold (default false). */
  bold?: boolean;
  /** Max: dims every line that nothing flows along (default true). */
  dim_idle_lines?: boolean;
  /** Max: the more power, the thicker the line (default false: all the same). */
  scale_lines?: boolean;
  /** Max: power mode: readings of grid, solar, battery and consumers below this many W count as 0 (default 0: none do). */
  zero_below?: number;
  /** Max: vertical layout: swaps solar and grid, so solar is on top and the grid on the left (default false). */
  solar_on_top?: boolean;
  /** Fork: unit for every circle without its own (default auto). */
  power_unit?: PowerUnit;
  /** Max: grid, low_carbon, solar and battery take a `name`; grid, solar and home a `secondary_info` (circle-info.ts). */
  grid: ActionsConfig & { entity: PowerEntity; energy?: EnergyPair; invert?: boolean; show_name?: boolean; name_inside?: boolean; power_unit?: PowerUnit; name?: string; secondary_info?: SecondaryInfoConfig;
    /** Max: prices per kWh (sensors or numbers): a small circle next to the grid shows the cost per hour (grid-extras.ts). */
    price?: { buy?: string | number; sell?: string | number };
    /** Max: the grid circle turns red while the entity has this state (default 'on') or a value below the limit (grid-extras.ts). */
    outage?: { entity: string; state?: string; below?: number } };
  /** Max: display: the low-carbon power (default), or its share and the fossil (CO₂) one as percentages. */
  low_carbon?: ActionsConfig & { entity: string; show_name?: boolean; name_inside?: boolean; power_unit?: PowerUnit; name?: string; display?: 'power' | 'percentage' };
  solar?: ActionsConfig & { entity?: string; energy?: string; sources: SolarSourceConfig[]; show_idle_sources?: boolean; name_inside?: boolean; show_name?: boolean; power_unit?: PowerUnit; name?: string; secondary_info?: SecondaryInfoConfig;
    /** Max: kWp of all panels together; the circle then shows what share of it they give right now (solar-share.ts). */
    peak_power?: number };
  /**
   * grid_link: flows between battery and grid (default true); false drops them and their line.
   * tap_action: what a tap on the battery circle does (default: more-info of the first bank's power).
   * hold_action, double_tap_action: what a long press and a double tap do (default nothing).
   * Each bank takes the same three for its own pill, defaulting to that bank's power and state of charge.
   */
  battery?: ActionsConfig & {
    banks: BankConfig[]; name_inside?: boolean; show_name?: boolean; grid_link?: boolean; name?: string;
    /** Max: the time to empty or full on the bank circles (default false); needs each bank's capacity (battery-time.ts). */
    show_time?: boolean;
    /** Fork: each bank's name on full-size bank circles (default true). */
    show_bank_names?: boolean;
    /** Fork: bank names inside the circles instead of below them (default false). */
    bank_names_inside?: boolean;
    /** Fork: what a tap on the battery's % opens (default: the bank's charge when there is one bank). */
    soc_entity?: string;
    /** Fork: unit of the battery circle, and of banks without their own. */
    power_unit?: PowerUnit;
  };
  /** show_consumers: inner ring with the visible consumers' shares of home (default true). */
  home?: ActionsConfig & {
    entity?: string; energy?: string; show_consumers?: boolean; power_unit?: PowerUnit; secondary_info?: SecondaryInfoConfig;
    /** Max: the share of home not taken from the grid, of this moment or of today (self-sufficiency.ts). */
    self_sufficiency?: 'now' | 'today';
    /** Fork: home's figure less the top-level consumers that are on (default false; the rings keep the whole home). */
    subtract_consumers?: boolean;
    /** Fork: the consumers' shares as arcs of home's outer ring, the sources sharing the rest (default false); independent of show_consumers. */
    consumers_in_main_ring?: boolean;
  };
  consumers?: ConsumersConfig;
}

export interface HassEntity { state: string; attributes: Record<string, any> }
export interface HassLike {
  states: Record<string, HassEntity>;
  callWS?: <T>(msg: Record<string, unknown>) => Promise<T>;
  config?: { time_zone?: string; currency?: string };
  /** The logged-in user's language, for the card's own texts (i18n). */
  locale?: { language?: string };
  language?: string;
}

/** Every `w` is in W in power mode and in kWh (today) in energy mode. */
export interface Readings {
  gridImport: number | null;
  gridExport: number | null;
  fossilPct: number | null;
  /** Today's low-carbon kWh from the statistics (energy mode only); in power mode it comes from the flows. */
  lowCarbon?: number | null;
  solarSources: { entity: string; name: string; w: number | null }[];
  solarTotal: number | null;
  /** w: + discharge, − charge */
  banks: { entity: string; name: string; w: number | null; soc: number | null; charge?: number | null; discharge?: number | null }[];
  batteryNet: number | null;
  /** Total charge and discharge: from the net in power mode, from each bank's counters in energy mode. */
  batteryCharge: number | null;
  batteryDischarge: number | null;
  batterySoc: number | null;
  homeEntityW: number | null;
  consumers: { id: string; entity: string; name: string; color: string; icon?: string; w: number | null; parent?: string }[];
}
