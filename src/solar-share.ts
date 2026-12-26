/**
 * Max addition (Power Flow Multi Card Max): how much of their peak power the solar panels give right now.
 *
 * `solar.peak_power` (kWp, all panels together) turns it on: the border of the solar circle becomes a gauge
 * that fills up clockwise, and the percentage stands next to the icon. Power mode only.
 */

/** The share in whole percent; null when the option is off or the power is unknown. Cold, bright moments can exceed 100. */
export function solarShare(peakKwp: number | string | undefined, w: number | null): number | null {
  const peak = Number(peakKwp);
  if (!(peak > 0) || !Number.isFinite(peak) || w === null) return null;
  return Math.round((100 * Math.max(0, w)) / (peak * 1000));
}

/** Text next to the icon; none at 0 %, so the circle stays calm at night. */
export function shareText(share: number | null): string | undefined {
  return share ? `${share}%` : undefined;
}

/** Middles of an icon of `size` and of the text to its right, the two centred together around x. */
export function iconAndText(x: number, size: number, text: string, fontSize: number): { icon: number; text: number } {
  const gap = 1.5;
  // A digit takes about 0.56 of the font size, the percent sign 0.73.
  const width = ((text.length - 1) * 0.56 + 0.73) * fontSize;
  const left = x - (size + gap + width) / 2;
  return { icon: left + size / 2, text: left + size + gap + width / 2 };
}
