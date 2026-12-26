/**
 * Max addition (Power Flow Multi Card Max): home's total, and the "other" circle.
 *
 * `consumers.show_other: true` adds one more consumer circle for everything that has no sensor of its
 * own: home's total less every configured top-level consumer (a child is already part of its parent).
 * It is ranked, dimmed and hidden like any other consumer, but opens nothing, as it has no entity.
 */
import { computeFlows, totalsFromReadings } from './flows';
import { aboveNoise, DEFAULT_CONSUMER_COLOR } from './readings';
import { homeFigure } from './power-units';
import type { CardConfig, Readings } from './types';

/** Stands in for the entity of the "other" circle. */
export const OTHER_ID = '__other__';

/** The whole home: its own entity when set, else what flows in from solar, battery and grid. */
export function homeTotal(r: Readings, cfg: CardConfig): number | null {
  if (r.homeEntityW !== null) return r.homeEntityW;
  // In energy mode home is only computed once every flow it comes from is known, so a missing answer shows a dash, not 0.
  const known = r.gridImport !== null && r.gridExport !== null && (!cfg.solar || r.solarTotal !== null)
    && (!cfg.battery?.banks?.length || (r.batteryCharge !== null && r.batteryDischarge !== null));
  if (cfg.mode === 'energy' && !known) return null;
  return computeFlows(totalsFromReadings(r), r.fossilPct, cfg.battery?.grid_link !== false).home;
}

/** Adds the "other" consumer to the readings when `consumers.show_other` is on; `name` is what it is called without an `other_name`. */
export function withOther(r: Readings, cfg: CardConfig, name = 'Other'): Readings {
  if (!cfg.consumers?.show_other) return r;
  // With the grid or a bank unknown the computed home is only a part of it, so the rest is unknown too.
  const partial = r.homeEntityW === null && (r.gridImport === null || r.banks.some((b) => b.w === null));
  const rest = partial ? null : homeFigure(homeTotal(r, cfg), r.consumers, true);
  const w = cfg.mode === 'energy' ? rest : aboveNoise(cfg, rest);
  return {
    ...r,
    consumers: [...r.consumers, {
      id: OTHER_ID, entity: OTHER_ID, name: cfg.consumers.other_name || name, color: DEFAULT_CONSUMER_COLOR,
      icon: 'mdi:dots-horizontal-circle-outline', w,
    }],
  };
}
