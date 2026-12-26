/**
 * Max addition (Power Flow Multi Card Max): what the grid, low-carbon, solar, battery and home circles
 * can say besides their power: a name of your own, a secondary value (e.g. today's kWh), and the
 * low-carbon share as a percentage.
 */
import { translate } from './i18n';
import { smallFont } from './secondary-info';
import type { CardConfig, Readings } from './types';
import { truncate } from './units';

/** The name of a main circle: its own `name`, else the built-in one in the user's language (i18n). */
export function circleName(cfg: CardConfig, key: 'grid' | 'low_carbon' | 'solar' | 'battery', language: string): string {
  return truncate(cfg[key]?.name || translate(language, key), 16);
}

/** Font size for a name inside a circle of radius r: at most `max`, smaller for a long name. `dy` as in smallFont. */
export function nameSize(name: string, r: number, dy: number, max: number): number {
  return smallFont(name, r, dy, max);
}

/**
 * The shares for `low_carbon.display: percentage`: fossil (shown as CO₂) and the rest of the grid's power.
 * In energy mode they are today's, from the kWh. Both are whole and always add up to 100.
 */
export function lowCarbonShares(r: Readings, energy: boolean): { fossil: number; low: number } | null {
  const pct = energy
    ? (r.lowCarbon !== null && r.lowCarbon !== undefined && (r.gridImport ?? 0) > 0 ? 100 - (r.lowCarbon / r.gridImport!) * 100 : null)
    : r.fossilPct;
  if (pct === null) return null;
  const fossil = Math.round(Math.min(100, Math.max(0, pct)));
  return { fossil, low: 100 - fossil };
}
