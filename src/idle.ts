/**
 * Max addition (Power Flow Multi Card Max): consumers that stay on the card while they draw nothing.
 *
 * Without it a consumer at 0 W (or below its minimum) leaves the card and takes its secondary value
 * with it, so a car's charge only shows while the car is charging. `consumers.show_idle: true` keeps
 * every consumer; `show_idle` on a device overrides that for the one device, either way.
 * An idle consumer is drawn dimmed, without moving dots, and ranks after the ones that are on.
 */
import { OTHER_ID } from './other';
import { consumerMin } from './readings';
import type { CardConfig, DeviceConfig } from './types';

/** Whether this device stays on the card while idle: its own `show_idle`, else `consumers.show_idle`. */
export function showsIdle(cfg: CardConfig, device: DeviceConfig | undefined): boolean {
  return device?.show_idle ?? cfg.consumers?.show_idle ?? false;
}

/** The entities of the devices that stay on the card while idle; the "other" circle follows `consumers.show_idle`. */
export function idleShown(cfg: CardConfig): Set<string> {
  const ids = (cfg.consumers?.devices ?? []).filter((d) => showsIdle(cfg, d)).map((d) => d.entity);
  return new Set(cfg.consumers?.show_other && showsIdle(cfg, undefined) ? [...ids, OTHER_ID] : ids);
}

/** Below this a value rounds to 0 on the card. */
const ZERO_W = 0.5;
const ZERO_KWH = 0.005;

/** Whether a power (kWh in energy mode) would show as 0. */
export function showsAsZero(cfg: CardConfig, w: number): boolean {
  return w < (cfg.mode === 'energy' ? ZERO_KWH : ZERO_W);
}

/**
 * Whether the "0 W" of an idle consumer is left out: it says nothing its dimmed circle doesn't.
 * A dash (unavailable) and a value below the minimum stay, and `consumers.show_zero: true` keeps the zeros too.
 */
export function hidesZero(cfg: CardConfig, device: DeviceConfig | undefined, w: number | null): boolean {
  return cfg.consumers?.show_zero !== true && w !== null && showsAsZero(cfg, w) && isIdle(cfg, device, w);
}

/** Whether a consumer is on the card only because of `show_idle`, so it is drawn dimmed. */
export function isIdle(cfg: CardConfig, device: DeviceConfig | undefined, w: number | null): boolean {
  return showsIdle(cfg, device) && (!isOn(cfg, device, w) || showsAsZero(cfg, w ?? 0));
}

/** Whether a consumer is on: above zero and above its own (or the global) minimum. An unavailable one (null) is not. */
export function isOn(cfg: CardConfig, device: DeviceConfig | undefined, w: number | null): boolean {
  return w !== null && w > 0 && w >= consumerMin(cfg, device);
}
