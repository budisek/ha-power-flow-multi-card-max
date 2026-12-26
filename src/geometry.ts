import { BANK_ROW_OFFSET, bankRow } from './bank-pills';
import {
  BANK_PILLS_Y, BASE_WIDTH, capacity as horizontalCapacity, consumerPath as horizontalPath, consumerRoute as horizontalRoute,
  consumerSlots as horizontalSlots, HEIGHT, NODES, PILL_R, pillRow, PILLS_MAX_WIDTH, SOLAR_PILLS_Y, viewBox as horizontalViewBox,
  type Circle, type Pt, type Slot,
} from './layout';

export type LayoutName = 'horizontal' | 'vertical';

/** A text position: anchor as in SVG text-anchor. */
export interface Label { x: number; y: number; anchor: 'start' | 'middle' | 'end' }

/** Everything that differs between layouts: where the circles sit and how the flows between them run. */
export interface Geometry {
  nodes: { lowCarbon: Circle; grid: Circle; solar: Circle; battery: Circle; home: Circle };
  /** Most consumers the layout can show. */
  capacity(columns: number): number;
  /** Max: fullSize (consumers.full_size) keeps every column at full size; only the horizontal layout ever shrinks them. */
  viewBox(count: number, columns: number, namesOutside: boolean, fullSize?: boolean): { width: number; height: number };
  slots(count: number, columns: number, namesOutside: boolean, fullSize?: boolean): Slot[];
  consumerPath(slot: Slot): string;
  /** Rough polyline of a consumer path, for keeping child pills off it. */
  consumerRoute(slot: Slot): Pt[];
  solarPills(n: number): Slot[];
  /** Max: the line from a solar source's pill into the solar circle. */
  solarPillPath(pill: Circle): string;
  bankPills(n: number): Slot[];
  /** Max: the small circle with the grid's cost; it makes room when the grid's name is below its circle. */
  costPill(nameOutside: boolean): Circle;
  flows: { lowCarbonGrid: string; gridHome: string; solarHome: string; solarGrid: string; batteryHome: string; gridBattery: string; solarBattery: string };
  /** Rough shape of the fixed flows, so child pills stay off them. */
  fixedRoutes: Pt[][];
  /** Names drawn outside their circle: "Solar" and "Battery" when not inside, and "Grid". */
  labels: { solar: Label; battery: Label; grid?: Label };
  /** Arrows on the grid circle pointing the way energy goes: towards home (import) and back (export). */
  gridArrows: { import: string; export: string };
}

const r1 = (v: number) => Math.round(v * 10) / 10;

/** Point on the edge of a circle, in the direction (dx, dy) from its centre. */
function edge(c: Circle, dx: number, dy: number): Pt {
  const d = Math.hypot(dx, dy);
  return { x: r1(c.x + (dx / d) * c.r), y: r1(c.y + (dy / d) * c.r) };
}

/**
 * The flows between grid, solar, battery and home, as offsets from the point where they cross.
 * `at` turns an offset along/across the solar–battery axis into a point, so both layouts share
 * the same curves: horizontal has solar above battery, vertical has solar left of battery.
 */
function crossFlows(at: (along: number, across: number) => Pt, n: Geometry['nodes'], gridEnd: number, homeEnd: number) {
  const p = (along: number, across: number) => { const q = at(along, across); return `${q.x},${q.y}`; };
  /** Edge of c in the direction (along, across). */
  const out = (c: Circle, along: number, across: number) => {
    const q = at(along, across);
    const o = at(0, 0);
    return edge(c, q.x - o.x, q.y - o.y);
  };
  const solarHome = out(n.solar, 30, 10);
  const solarGrid = out(n.solar, 30, -10);
  const batteryHome = out(n.battery, -30, 10);
  const batteryGrid = out(n.battery, -30, -10);
  const s = (q: Pt) => `${q.x},${q.y}`;
  return {
    flows: {
      gridHome: `M${p(0, gridEnd)} L${p(0, homeEnd)}`,
      solarHome: `M${s(solarHome)} C${p(-15, 20)} ${p(-5, 50)} ${p(-5, homeEnd)}`,
      solarGrid: `M${s(solarGrid)} C${p(-15, -20)} ${p(-5, -50)} ${p(-5, gridEnd)}`,
      batteryHome: `M${s(batteryHome)} C${p(15, 20)} ${p(5, 50)} ${p(5, homeEnd)}`,
      gridBattery: `M${p(5, gridEnd)} C${p(5, -50)} ${p(15, -20)} ${s(batteryGrid)}`,
      solarBattery: `M${s(out(n.solar, 1, 0))} L${s(out(n.battery, -1, 0))}`,
    },
    routes: [
      [at(0, gridEnd), at(0, homeEnd)],
      [solarHome, at(-15, 35), at(-5, homeEnd)],
      [solarGrid, at(-15, -35), at(-5, gridEnd)],
      [batteryHome, at(15, 35), at(5, homeEnd)],
      [at(5, gridEnd), at(15, -35), batteryGrid],
      [out(n.solar, 1, 0), out(n.battery, -1, 0)],
    ],
  };
}

/** The line from a pill above the solar circle down into its top. */
function pillAbovePath(p: Circle, solar: Circle): string {
  const midY = (p.y + p.r + solar.y - solar.r) / 2;
  const tx = solar.x + (p.x - solar.x) * 0.2;
  return `M${p.x},${p.y + p.r} C${p.x},${midY} ${tx},${midY} ${tx},${solar.y - solar.r + 1}`;
}

/** Max: the same curve ("M a C b c d") the other way round, so its dot runs from d to a. */
function reversed(path: string): string {
  const [a, b, c, d] = path.replace(/[MC]/g, '').split(' ');
  return `M${d} C${c} ${b} ${a}`;
}

const horizontal: Geometry = (() => {
  const n = NODES;
  const centre = { x: n.solar.x, y: n.grid.y };
  // Along the axis is down (solar above, battery below); across is right (grid left, home right).
  const cross = crossFlows((along, across) => ({ x: centre.x + across, y: centre.y + along }), n,
    n.grid.x + n.grid.r - centre.x, n.home.x - n.home.r - centre.x);
  return {
    nodes: n,
    capacity: horizontalCapacity,
    viewBox: (_count, columns, _namesOutside, fullSize) => horizontalViewBox(columns, 'small', fullSize),
    slots: (count, columns, _namesOutside, fullSize) => horizontalSlots(count, columns, fullSize),
    consumerPath: (slot) => horizontalPath(slot, 0, 0, 0),
    consumerRoute: horizontalRoute,
    solarPills: (k) => pillRow(k, n.solar.x, SOLAR_PILLS_Y, PILLS_MAX_WIDTH),
    solarPillPath: (p) => pillAbovePath(p, n.solar),
    // Fork: full-size bank circles (bank-pills.ts).
    bankPills: (k) => bankRow(k, n.battery.x, n.battery.y + n.battery.r + BANK_ROW_OFFSET),
    costPill: (outside) => ({ x: n.grid.x, y: n.grid.y + n.grid.r + (outside ? 38 : 28), r: PILL_R }),
    flows: {
      ...cross.flows,
      lowCarbonGrid: `M${n.lowCarbon.x},${n.lowCarbon.y + n.lowCarbon.r} L${n.grid.x},${n.grid.y - n.grid.r}`,
    },
    fixedRoutes: [[n.lowCarbon, n.grid], ...cross.routes],
    labels: {
      solar: { x: n.solar.x + n.solar.r * 0.84, y: n.solar.y - n.solar.r * 0.69, anchor: 'start' },
      battery: { x: n.battery.x + n.battery.r * 0.84, y: n.battery.y + n.battery.r * 0.95, anchor: 'start' },
    },
    gridArrows: { import: '→', export: '←' },
  };
})();

/**
 * Vertical: grid on top, home below it, solar left and battery right, consumers in three columns
 * under home. The middle column starts just below home; the outer columns start higher, beside
 * home, so each row is staggered and the rows pack closer than a plain grid. It is drawn narrower
 * than the horizontal layout with the same radii, so at the same card width every circle and text
 * comes out about 28 % bigger.
 * Max: `solar_on_top` swaps solar and grid: solar on top, grid left with the low-carbon circle above it.
 */
const VERTICAL_WIDTH = 376;
const V_COLUMNS = 3;
const V_ROWS = 4;
const V_R = 32;
const V_COL_STEP = 118;
/** y of the first middle consumer (below home) and of the first outer ones (beside home). */
const V_MIDDLE_FIRST = 376;
const V_OUTER_FIRST = 296;
/** The card keeps the height of this many consumers, so it does not jump as consumers come and go. */
const V_FIXED_COUNT = 8;

function verticalGeometry(solarOnTop: boolean): Geometry {
  const cx = VERTICAL_WIDTH / 2;
  const top = { x: cx, y: 62, r: 38 };
  const left = { x: cx - 124, y: 172, r: 38 };
  const n = {
    grid: solarOnTop ? left : top,
    // Always next to the grid: right of it, or above it when the grid is on the left.
    lowCarbon: { x: solarOnTop ? left.x : cx + 118, y: 62, r: 34 },
    solar: solarOnTop ? top : left,
    battery: { x: cx + 124, y: 172, r: 38 },
    home: { x: cx, y: 284, r: 42 },
  };
  const centre = { x: cx, y: left.y };
  // Along the axis is right (solar left, battery right); across is down (grid above, home below).
  // The curves only depend on the places, so with solar on top they are worked out as if the two were not swapped...
  const cross = crossFlows((along, across) => ({ x: centre.x + along, y: centre.y + across }), { ...n, solar: left, grid: top },
    top.y + top.r - centre.y, n.home.y - n.home.r - centre.y);
  // ...and then handed to the flows that really run between those places.
  const c = cross.flows;
  const flows = solarOnTop ? {
    solarHome: c.gridHome, gridHome: c.solarHome, solarGrid: reversed(c.solarGrid),
    solarBattery: c.gridBattery, gridBattery: c.solarBattery, batteryHome: c.batteryHome,
  } : c;
  const xs = [cx, cx - V_COL_STEP, cx + V_COL_STEP];
  const rowStep = (outside: boolean) => (outside ? 82 : 70);
  /**
   * The gap a path runs down to reach a slot below the first row, and its place in that gap. The left
   * and right columns use the gap on their side; the middle column alternates, so both gaps carry
   * about as many lines.
   * Max: the places are nested so that no line ever crosses another. Counting from the middle column
   * outwards: first the lines that turn back to the middle column, the nearest circle first, then the
   * ones that turn outwards, the nearest circle last. Each line thus leaves the gap at its edge.
   */
  const lane = (s: Slot): { side: 1 | -1; place: number } => {
    const k = (s.row ?? 1) - 1;
    if (s.x === cx) return { side: k % 2 === 0 ? 1 : -1, place: k / 2 };
    return { side: s.x < cx ? -1 : 1, place: V_ROWS - k };
  };
  /** x of a lane; lines sharing a gap sit 5 apart, around its centre. */
  const laneX = (s: Slot) => {
    const { side, place } = lane(s);
    return cx + side * (V_COL_STEP / 2 + (place - 2) * 5);
  };
  const homeBottom = (x: number): Pt => ({ x, y: r1(n.home.y + Math.sqrt(n.home.r ** 2 - (x - n.home.x) ** 2)) });
  /** Where a path to a lane leaves home: spread along its bottom edge, in the order of the lanes. */
  const start = (s: Slot): Pt => {
    const { side, place } = lane(s);
    return homeBottom(n.home.x + side * (12 + place * 5));
  };
  /** Where a path from a lane enters a slot: its upper edge on the lane's side. */
  const entry = (s: Slot, lx: number) => edge(s, lx - s.x, -40);
  const slots = (count: number, outside: boolean): Slot[] =>
    Array.from({ length: Math.max(0, Math.min(count, V_COLUMNS * V_ROWS)) }, (_, i) => {
      const row = Math.floor(i / V_COLUMNS);
      // Closest to home first: the middle one in the first row, the outer ones in the rest.
      const col = row === 0 ? i % V_COLUMNS : [1, 2, 0][i % V_COLUMNS];
      const y = (col === 0 ? V_MIDDLE_FIRST : V_OUTER_FIRST) + row * rowStep(outside);
      return { x: xs[col], y, r: V_R, labelBelow: true, row };
    });
  return {
    nodes: n,
    capacity: () => V_COLUMNS * V_ROWS,
    viewBox: (count, _columns, outside) => {
      const bottom = Math.max(n.home.y + n.home.r, ...slots(Math.max(count, V_FIXED_COUNT), outside).map((s) => s.y + s.r));
      return { width: VERTICAL_WIDTH, height: bottom + (outside ? 18 : 8) };
    },
    slots: (count, _columns, outside) => slots(count, outside),
    consumerPath: (s) => {
      const h = n.home;
      if (!s.row) {
        if (s.x === h.x) return `M${h.x},${h.y + h.r} L${s.x},${s.y - s.r}`;
        const a = edge(h, s.x - h.x, s.y - h.y);
        const b = edge(s, h.x - s.x, h.y - s.y);
        return `M${a.x},${a.y} L${b.x},${b.y}`;
      }
      const lx = laneX(s);
      const a = start(s);
      const e = entry(s, lx);
      const laneTop = a.y + 32;
      const laneEnd = e.y - 22;
      // Too close for a lane: one curve, turning off as early as the lanes beside it do, so it stays clear of them.
      if (laneEnd <= laneTop) return `M${a.x},${a.y} C${a.x},${a.y + 18} ${lx},${r1(Math.min(e.y - 14, a.y + 12))} ${e.x},${e.y}`;
      return `M${a.x},${a.y} C${a.x},${a.y + 18} ${lx},${a.y + 12} ${lx},${laneTop}`
        + ` L${lx},${laneEnd} Q${lx},${r1(e.y - 6)} ${e.x},${e.y}`;
    },
    consumerRoute: (s) => {
      if (!s.row) return [n.home, s];
      const lx = laneX(s);
      const a = start(s);
      const e = entry(s, lx);
      return [n.home, a, { x: lx, y: Math.min(a.y + 32, e.y) }, { x: lx, y: e.y }, s];
    },
    // Solar is at the left edge, so its sources sit in a narrower row above it.
    // On top there is no room above solar: its sources go right of it, one above the other.
    solarPills: (k) => (solarOnTop ? pillRow(k, n.solar.y, n.solar.x + n.solar.r + 48, 110).map((p) => ({ ...p, x: p.y, y: p.x }))
      : pillRow(k, n.solar.x, n.solar.y - n.solar.r - 46, 110)),
    solarPillPath: (p) => {
      if (!solarOnTop) return pillAbovePath(p, n.solar);
      const s = n.solar;
      const midX = (p.x - p.r + s.x + s.r) / 2;
      const ty = s.y + (p.y - s.y) * 0.2;
      return `M${p.x - p.r},${p.y} C${midX},${p.y} ${midX},${ty} ${s.x + s.r - 1},${ty}`;
    },
    bankPills: (k) => pillRow(k, n.battery.x, n.battery.y + n.battery.r + 28, 110),
    // Under the grid like the battery's banks; with the grid on top it goes between the grid and the battery.
    costPill: (outside) => (!solarOnTop ? { x: cx + 62, y: 108, r: PILL_R }
      : outside ? { x: n.grid.x - 14, y: n.grid.y + n.grid.r + 40, r: PILL_R } : { x: n.grid.x, y: n.grid.y + n.grid.r + 28, r: PILL_R }),
    flows: {
      ...flows,
      lowCarbonGrid: solarOnTop ? `M${n.lowCarbon.x},${n.lowCarbon.y + n.lowCarbon.r} L${n.grid.x},${n.grid.y - n.grid.r}`
        : `M${n.lowCarbon.x - n.lowCarbon.r},${n.lowCarbon.y} L${n.grid.x + n.grid.r},${n.grid.y}`,
    },
    fixedRoutes: [[n.lowCarbon, n.grid], ...cross.routes],
    labels: {
      solar: { x: n.solar.x, y: solarOnTop ? n.solar.y - n.solar.r - 8 : n.solar.y + n.solar.r + 14, anchor: 'middle' },
      battery: { x: n.battery.x, y: n.battery.y - n.battery.r - 8, anchor: 'middle' },
      grid: solarOnTop ? { x: n.grid.x, y: n.grid.y + n.grid.r + 14, anchor: 'middle' } : { x: n.grid.x - n.grid.r - 6, y: n.grid.y + 4, anchor: 'end' },
    },
    gridArrows: solarOnTop ? { import: '→', export: '←' } : { import: '↓', export: '↑' },
  };
}

const vertical = verticalGeometry(false);
const verticalSolarTop = verticalGeometry(true);

/** Max: solarOnTop (`solar_on_top`) only concerns the vertical layout; the horizontal one has solar on top anyway. */
export function geometryFor(layout: LayoutName | undefined, solarOnTop = false): Geometry {
  if (layout !== 'vertical') return horizontal;
  return solarOnTop ? verticalSolarTop : vertical;
}

export { BASE_WIDTH, HEIGHT };
