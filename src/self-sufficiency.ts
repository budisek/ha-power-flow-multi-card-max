/**
 * Max addition (Power Flow Multi Card Max): the share of home that did not come from the grid.
 *
 * `home.self_sufficiency: now` works it out from the flows of this moment. `today` uses today's kWh from the
 * statistics, as the Energy dashboard's gauge does: everything imported today against everything home used.
 * It needs `grid.energy` and `home.energy` (or the counters of solar and the battery instead of the latter).
 */
import type { Flows } from './flows';
import { homeTotal } from './other';
import type { CardConfig, Readings } from './types';

/** Whether the card needs today's kWh for it, also in power mode. */
export function needsToday(cfg: CardConfig | undefined): boolean {
  return cfg?.home?.self_sufficiency === 'today';
}

/** The share in whole percent; null when home uses nothing or something is unknown. */
function percent(fromGrid: number | null, home: number | null): number | null {
  if (fromGrid === null || home === null || home <= 0) return null;
  return Math.round(100 * (1 - Math.min(1, Math.max(0, fromGrid) / home)));
}

export function sufficiencyNow(f: Flows): number | null {
  return percent(f.gridToHome, f.home);
}

/** today: the readings in kWh (readEnergyState). */
export function sufficiencyToday(today: Readings, cfg: CardConfig): number | null {
  return percent(today.gridImport, homeTotal(today, { ...cfg, mode: 'energy' }));
}
