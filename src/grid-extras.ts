/**
 * Max addition (Power Flow Multi Card Max): what the grid costs right now, and a grid outage.
 *
 * `grid.price: {buy, sell}` (sensors with a price per kWh, or plain numbers) adds a small circle next to the
 * grid with the cost per hour at the power of this moment; while export earns more than import costs, the
 * amount has a plus. `grid.outage: {entity, state, below}` turns the grid circle red while the entity has
 * that state (default "on") or a value below the limit.
 */
import type { CardConfig, HassLike } from './types';

interface Price { value: number | null; currency?: string }

/** A price per kWh; a sensor may also give it per MWh or Wh. */
function priceOf(hass: HassLike, p: string | number | undefined): Price | undefined {
  if (p === undefined || p === '') return undefined;
  if (Number.isFinite(Number(p))) return { value: Number(p) };
  const s = hass.states[p as string];
  const n = s && s.state.trim() !== '' ? Number(s.state) : NaN;
  if (!Number.isFinite(n)) return { value: null };
  const unit = /^(.*?)\s*\/\s*([kM]?)Wh$/i.exec(String(s.attributes?.unit_of_measurement ?? ''));
  const perKwh = !unit || unit[2].toLowerCase() === 'k' ? n : unit[2] ? n / 1000 : n * 1000;
  return { value: perKwh, currency: unit?.[1] || undefined };
}

/** Per hour, in the currency of the prices: positive is paid, negative earned. Null when a price or power it needs is unknown. */
export interface Cost { perHour: number | null; currency: string }

/** Undefined when no purchase price is set. */
export function costNow(hass: HassLike, cfg: CardConfig, importW: number | null, exportW: number | null): Cost | undefined {
  const buy = priceOf(hass, cfg.grid.price?.buy);
  if (!buy) return undefined;
  // Without a feed-in price, export earns nothing.
  const sell = priceOf(hass, cfg.grid.price?.sell) ?? { value: 0 };
  const currency = buy.currency ?? sell.currency ?? hass.config?.currency ?? '';
  const part = (w: number | null, price: number | null) => (w === null ? null : w === 0 ? 0 : price === null ? null : (w / 1000) * price);
  const paid = part(importW, buy.value);
  const earned = part(exportW ?? 0, sell.value);
  return { perHour: paid === null || earned === null ? null : paid - earned, currency };
}

/** The amount in at most 4 digits, with a plus when it is earned. */
export function formatCost(perHour: number): string {
  const abs = Math.abs(perHour);
  const text = abs.toFixed(abs < 9.995 ? 2 : abs < 99.95 ? 1 : 0);
  return Number(text) === 0 ? '0' : `${perHour < 0 ? '+' : ''}${text}`;
}

/** Whether the grid is down. An unavailable or missing entity says nothing, unless that very state is the one asked for. */
export function gridOutage(hass: HassLike, cfg: CardConfig): boolean {
  const o = cfg.grid.outage;
  const s = o?.entity ? hass.states[o.entity]?.state : undefined;
  if (!o || s === undefined) return false;
  if (typeof o.below === 'number') {
    const n = s.trim() === '' ? NaN : Number(s);
    if (n < o.below) return true;
    if (!o.state) return false;
  }
  return s.toLowerCase() === (o.state || 'on').toLowerCase();
}
