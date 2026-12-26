/**
 * Max addition (Power Flow Multi Card Max): how long until a battery bank is empty or full.
 *
 * `battery.show_time: true` shows it on the bank's circle while the bank charges or discharges. It is an
 * estimate from the power right now, so it needs the bank's `capacity`; `min_soc` is the charge at which the
 * bank stops discharging (0 % when not set).
 */

/** Part of the charging power that never becomes charge; a home battery loses about a tenth. */
const CHARGE_LOSS = 0.1;
/** From here on the power is so small that the time says nothing. */
const MAX_HOURS = 100;

export interface TimeLeft { hours: number; charging: boolean }

/** w: + discharge, − charge. Null when something is unknown, and when the bank rests, is full or is at its limit. */
export function timeLeft(capacityKwh: number | null, soc: number | null, w: number | null, minSoc = 0): TimeLeft | null {
  if (!capacityKwh || capacityKwh < 0 || soc === null || !w) return null;
  const charging = w < 0;
  const percent = charging ? 100 - soc : soc - minSoc;
  if (percent <= 0) return null;
  const kw = (Math.abs(w) / 1000) * (charging ? 1 - CHARGE_LOSS : 1);
  const hours = ((percent / 100) * capacityKwh) / kw;
  return hours < MAX_HOURS ? { hours, charging } : null;
}

/** The time as one or two short parts: "45 min", "3 h" + "20 min" (in steps of 5 minutes), "14 h". */
export function durationParts(hours: number): string[] {
  const minutes = Math.round(hours * 60);
  if (minutes < 60) return [`${Math.max(1, minutes)} min`];
  if (hours >= 10) return [`${Math.round(hours)} h`];
  const steps = Math.round(minutes / 5) * 5;
  const rest = steps % 60;
  return [`${Math.floor(steps / 60)} h`, ...(rest ? [`${rest} min`] : [])];
}
