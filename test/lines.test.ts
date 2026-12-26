import { afterEach, describe, expect, it } from 'vitest';
import '../src/power-flow-multi-card';
import { geometryFor, type LayoutName } from '../src/geometry';
import type { Pt } from '../src/layout';
import type { CardConfig, HassLike } from '../src/types';

/** Max additions: consumer lines never cross, and lines nothing flows along are dimmed. */

/** Points along an SVG path made of absolute M, L, C and Q commands. */
function sample(d: string, steps = 24): Pt[] {
  const out: Pt[] = [];
  for (const [, cmd, args] of d.matchAll(/([MLCQ])([^MLCQ]*)/g)) {
    const n = args.trim().split(/[ ,]+/).map(Number);
    const p: Pt[] = [];
    for (let i = 0; i < n.length; i += 2) p.push({ x: n[i], y: n[i + 1] });
    if (cmd === 'M') { out.push(p[0]); continue; }
    const c = [out[out.length - 1], ...p];
    for (let s = 1; s <= steps; s++) {
      // De Casteljau: the same for lines (2 points), quadratics (3) and cubics (4).
      let q = c;
      while (q.length > 1) q = q.slice(1).map((b, i) => ({ x: q[i].x + (b.x - q[i].x) * (s / steps), y: q[i].y + (b.y - q[i].y) * (s / steps) }));
      out.push(q[0]);
    }
  }
  return out;
}
const side = (a: Pt, b: Pt, c: Pt) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
/** Whether two polylines cross; sharing their very first point (home) does not count. */
function cross(a: Pt[], b: Pt[]): boolean {
  for (let i = 1; i < a.length; i++) {
    for (let j = 1; j < b.length; j++) {
      if (side(a[i - 1], a[i], b[j - 1]) * side(a[i - 1], a[i], b[j]) < 0 && side(b[j - 1], b[j], a[i - 1]) * side(b[j - 1], b[j], a[i]) < 0) return true;
    }
  }
  return false;
}

type El = HTMLElement & { hass: HassLike; setConfig(c: CardConfig): void; updateComplete: Promise<boolean> };
afterEach(() => { document.body.innerHTML = ''; });

describe('lines nothing flows along', () => {
  const st = (state: string) => ({ state, attributes: { unit_of_measurement: 'W' } });
  async function lines(v: Record<string, string>, extra: Partial<CardConfig> = {}): Promise<Record<string, string>> {
    const el = document.createElement('power-flow-multi-card-max') as El;
    el.setConfig({ type: 'custom:power-flow-multi-card-max', layout: 'vertical', grid: { entity: 'grid' }, solar: { sources: [{ entity: 'pv' }] },
      battery: { banks: [{ power: 'bat', soc: 'soc' }] }, low_carbon: { entity: 'fossil' }, ...extra });
    el.hass = { states: Object.fromEntries(Object.entries({ grid: '0', pv: '0', bat: '0', soc: '20', fossil: '40', ...v }).map(([k, s]) => [k, st(s)])) };
    document.body.appendChild(el);
    await el.updateComplete;
    const dots = Array.from(el.shadowRoot!.querySelectorAll('[data-dot]')).map((d) => d.getAttribute('data-dot'));
    return Object.fromEntries(Array.from(el.shadowRoot!.querySelectorAll('[data-flow]')).map((p) => {
      const name = p.id.replace(/^pfmc\d+-/, '');
      return [name, `${p.classList.contains('idle') ? 'dim' : 'full'}${dots.includes(name) ? ' dot' : ''}`];
    }));
  }

  it('are dimmed; the ones in use keep their colour and dot', async () => {
    expect(await lines({ grid: '1000' })).toEqual({
      'lowcarbon-grid': 'full dot', 'grid-home': 'full dot', 'solar-home': 'dim', 'solar-grid': 'dim', 'solar-battery': 'dim',
      'battery-home': 'dim', 'grid-battery': 'dim', 'bank-0': 'dim',
    });
    document.body.innerHTML = '';
    expect(await lines({ grid: '-500', pv: '3000', bat: '-900' })).toMatchObject({
      'lowcarbon-grid': 'dim', 'grid-home': 'dim', 'solar-home': 'full dot', 'solar-grid': 'full dot', 'solar-battery': 'full dot',
      'battery-home': 'dim', 'grid-battery': 'dim', 'bank-0': 'full dot',
    });
  });

  it('count as unused while the card shows 0 W, and stay as they were with dim_idle_lines: false', async () => {
    expect((await lines({ grid: '1000', bat: '0.4' }))['battery-home']).toBe('dim');
    document.body.innerHTML = '';
    expect((await lines({ grid: '1000' }, { dim_idle_lines: false }))['solar-home']).toBe('full');
  });
});

describe('links to child pills', () => {
  const W = (n: number) => ({ state: String(n), attributes: { unit_of_measurement: 'W' } });
  // The user-sized card: 11 circles, with one or two children on each of them in turn.
  it.each([['vertical', 1], ['vertical', 2], ['horizontal', 1], ['horizontal', 2]] as [LayoutName, number][])('%s, %i on one parent: do not cross the consumer lines', async (layout, kids) => {
    const top = Array.from({ length: 11 }, (_, i) => ({ entity: `d${i}` }));
    const bad: string[] = [];
    for (let p = 0; p < top.length; p++) {
      const el = document.createElement('power-flow-multi-card-max') as El;
      const children = Array.from({ length: kids }, (_, k) => ({ entity: `k${k}`, parent: `d${p}` }));
      el.setConfig({ type: 'custom:power-flow-multi-card-max', layout, grid: { entity: 'grid' }, solar: { sources: [{ entity: 'pv' }] }, battery: { banks: [{ power: 'bat', soc: 'soc' }] },
        consumers: { columns: 3, full_size: true, max_visible: 11, devices: [...top, ...children] } });
      el.hass = { states: { grid: W(2000), pv: W(500), bat: W(-100), soc: W(20), k0: W(9), k1: W(8), ...Object.fromEntries(top.map((d, i) => [d.entity, W(1200 - i * 100)])) } };
      document.body.appendChild(el);
      await el.updateComplete;
      const get = (kind: string) => Array.from(el.shadowRoot!.querySelectorAll(`[data-flow="${kind}"]`)).map((n) => sample(n.getAttribute('d')!));
      const [links, lines] = [get('child'), get('consumer')];
      expect(links).toHaveLength(kids);
      links.forEach((l) => lines.forEach((c, i) => { if (cross(l, c)) bad.push(`parent ${p}, line ${i}`); }));
      el.remove();
    }
    expect(bad).toEqual([]);
  });
});

describe('consumer lines', () => {
  const cases: [LayoutName, number, boolean, boolean, boolean?][] = [
    ['vertical', 3, false, false], ['vertical', 3, true, false], ['vertical', 3, false, false, true], ['vertical', 3, true, false, true],
    ...[1, 2, 3, 4, 5, 6].flatMap((c) => [['horizontal', c, false, false], ['horizontal', c, false, true]] as [LayoutName, number, boolean, boolean][]),
  ];
  it.each(cases)('%s, %i columns (names outside: %s, full size: %s): never cross each other or run through a circle', (layout, columns, outside, full, solarOnTop) => {
    const g = geometryFor(layout, solarOnTop);
    for (let count = 1; count <= g.capacity(columns); count++) {
      const slots = g.slots(count, columns, outside, full);
      const lines = slots.map((s) => sample(g.consumerPath(s)));
      lines.forEach((a, i) => {
        lines.slice(i + 1).forEach((b, j) => expect(cross(a, b), `${count} consumers: lines ${i} and ${i + 1 + j}`).toBe(false));
        slots.forEach((c, j) => {
          if (i === j) return;
          expect(Math.min(...a.map((p) => Math.hypot(p.x - c.x, p.y - c.y))) - c.r, `${count} consumers: line ${i} and circle ${j}`).toBeGreaterThan(1);
        });
        for (const [name, d] of Object.entries(g.flows)) expect(cross(a, sample(d)), `${count} consumers: line ${i} and ${name}`).toBe(false);
      });
    }
  });
});
