import { html, LitElement, nothing, svg, type PropertyValues, type SVGTemplateResult } from 'lit';
import { property, state } from 'lit/decorators.js';
import { computeFlows, totalsFromReadings, type Flows } from './flows';
import { geometryFor, type Geometry, type Label } from './geometry';
import { PILL_R, placeSatellite, type Circle, type Obstacles, type Pt, type Rect, type Slot } from './layout';
import './editor';
import { bankNameMode, bankPowerLine, FULL_BANK_R, insideNameLine } from './bank-pills';
import { durationParts, timeLeft } from './battery-time';
import { EnergyStore } from './energy';
import { INFO_PILL_R, secondaryText, smallFont } from './secondary-info';
import { circleName, lowCarbonShares, nameSize } from './circle-info';
import { circleUnits, formatPowerIn, homeFigure } from './power-units';
import { homeArcs } from './home-ring';
import { batterySocEntity, tapZone, tappedEntity } from './tap-zones';
import { fittedHeight, fittedWidth, reservedConsumers } from './fit-width';
import { hidesZero, idleShown, isIdle, isOn, showsAsZero, showsIdle } from './idle';
import { costNow, formatCost, gridOutage } from './grid-extras';
import { needsToday, sufficiencyNow, sufficiencyToday } from './self-sufficiency';
import { iconAndText, shareText as solarShareText, solarShare } from './solar-share';
import { languageOf, linkArrow, translate, type Key } from './i18n';
import { homeTotal, OTHER_ID, withOther } from './other';
import { ConsumerRanker } from './ranking';
import { capacity, consumerMin, normalizeConfig, readEnergyState, readState } from './readings';
import { COLORS, styles } from './styles';
import type { ActionConfig, ActionsConfig, CardConfig, HassLike, PowerUnit, Readings, SecondaryInfoConfig } from './types';
import { dotDuration, ENERGY_REF_KWH, formatEnergy, lineWidth, truncate } from './units';

/** Below this total (W, or kWh today in energy mode) solar counts as idle and its source pills are hidden. */
const IDLE_SOLAR_W = 10;
const IDLE_SOLAR_KWH = 0.01;
/** How often (ms) energy mode fetches today's totals again. */
const ENERGY_REFRESH_MS = 300_000;

const DASH = '—';

/** How long (ms) a press must last to count as a hold. */
const HOLD_MS = 500;
/** How long (ms) a tap waits for a second one, when a double tap action is set. */
const DOUBLE_TAP_MS = 250;

/** Box an outside label of `chars` characters takes, so child pills can avoid it. */
function labelRect(l: Label, chars: number, size = 10): Rect {
  const w = chars * size * 0.55;
  const x0 = l.anchor === 'start' ? l.x : l.anchor === 'end' ? l.x - w : l.x - w / 2;
  return { x0, y0: l.y - size, x1: x0 + w, y1: l.y + 2 };
}

/**
 * WebKit draws a positioned element inside <foreignObject> without the SVG's viewBox scale
 * (WebKit bug 23113), and HA's ha-svg-icon is position: relative: in Safari the icons land
 * outside their circles. This sheet, added to each ha-icon's shadow root, takes it out of
 * positioned layout.
 */
let iconFix: CSSStyleSheet | undefined;
/** Adds iconFix to every ha-icon under `root`; false when some ha-icon has no shadow root yet. */
function fixIcons(root: ParentNode): boolean {
  iconFix ??= (() => { const s = new CSSStyleSheet(); s.replaceSync('ha-svg-icon { position: static !important; }'); return s; })();
  let all = true;
  for (const icon of Array.from(root.querySelectorAll('ha-icon'))) {
    const shadow = icon.shadowRoot;
    if (!shadow) all = false;
    else if (!shadow.adoptedStyleSheets.includes(iconFix)) shadow.adoptedStyleSheets = [...shadow.adoptedStyleSheets, iconFix];
  }
  return all;
}

type NameMode = 'inside' | 'outside' | 'none';
const nameMode = (o?: { show_name?: boolean; name_inside?: boolean }): NameMode =>
  o?.show_name === false ? 'none' : o?.name_inside === false ? 'outside' : 'inside';

/** mdi battery icon matching the state of charge, in steps of 10 %. */
function batteryIcon(soc: number | null): string {
  if (soc === null) return 'mdi:battery-unknown';
  const step = Math.round(Math.max(0, Math.min(100, soc)) / 10) * 10;
  return step >= 100 ? 'mdi:battery' : step <= 0 ? 'mdi:battery-outline' : `mdi:battery-${step}`;
}

function segments(route: Pt[]): Obstacles['segments'] {
  return route.slice(1).map((p, i) => ({ x0: route[i].x, y0: route[i].y, x1: p.x, y1: p.y }));
}

let instanceCounter = 0;

/** entity (fork): a tap on this line opens that entity's more-info instead of the circle's (tap-zones.ts). */
interface Line { text: string; color?: string; size?: number; entity?: string }

const NAME_COLOR = 'var(--secondary-text-color)';
/** Room kept above the topmost circle or name. */
const TOP_MARGIN = 6;
/** Width (viewBox units) a name may take inside a full-size consumer circle; longer names get a smaller font. */
const CONSUMER_NAME_WIDTH = 50;
/** Font size for a pill's value: at most `max`, and small enough for the text to fit across the pill. */
const pillFont = (text: string, r: number, max: number) => Math.min(max, r * 0.62, (2 * r - 2) / (text.length * 0.55));
/** A name written inside its circle, under the value. */
const nameLine = (text: string, size = 8): Line => ({ text, size, color: NAME_COLOR });

export class PowerFlowMultiCard extends LitElement {
  static styles = styles;

  @property({ attribute: false }) hass?: HassLike;
  @state() private config?: CardConfig;
  /** Consumer whose name shows while hovered, when names are hidden. */
  @state() private hovered?: { name: string; c: Circle };
  /** Bumped whenever the energy snapshot changes, so the card re-ranks and redraws. */
  @state() private energyRev = 0;

  private readonly energy = new EnergyStore(() => { this.energyRev++; });
  /** The config the energy totals were last fetched for. */
  private fetchedFor?: CardConfig;
  private refreshTimer?: ReturnType<typeof setInterval>;

  private ranker?: ConsumerRanker;
  private visible: string[] = [];
  private readonly uid = `pfmc${++instanceCounter}`;
  /** Label boxes drawn in the current render, so child pills can avoid them. */
  private labelRects: Rect[] = [];
  private holdTimer?: ReturnType<typeof setTimeout>;
  private tapTimer?: ReturnType<typeof setTimeout>;
  /** The tap waiting for a second one: the node it landed on and what it does if none follows. */
  private pendingTap?: { key: string; run: () => void };
  /** A hold action ran on the current press, so the click that ends it is not a tap. */
  private held = false;

  static getConfigElement(): HTMLElement {
    return document.createElement('power-flow-multi-card-max-editor');
  }

  /** Picks a power sensor (preferably the grid's) so the card picker can show a preview. */
  static getStubConfig(hass?: HassLike): CardConfig {
    const power = Object.entries(hass?.states ?? {})
      .filter(([id, s]) => id.startsWith('sensor.') && s.attributes?.device_class === 'power')
      .map(([id]) => id);
    const grid = power.find((id) => /grid|rede/.test(id)) ?? power[0] ?? 'sensor.grid_power';
    return { type: 'custom:power-flow-multi-card-max', grid: { entity: grid } };
  }

  setConfig(config: CardConfig): void {
    const c = normalizeConfig(config);
    this.config = c;
    const k = c.consumers;
    this.ranker = k
      ? new ConsumerRanker({
        maxVisible: k.max_visible!, minPower: consumerMin(c, undefined), marginPct: k.sort_margin!, holdMs: k.sort_hold! * 1000,
        minPowerById: Object.fromEntries(k.devices.map((d) => [d.entity, consumerMin(c, d)])),
        alwaysShown: idleShown(c),
      })
      : undefined;
  }

  getCardSize(): number {
    return (this.config?.layout === 'vertical' ? 9 : 5) + (this.config?.link_dashboard ? 1 : 0);
  }

  private get energyMode(): boolean {
    return this.config?.mode === 'energy';
  }

  /** Whether today's totals are fetched: in energy mode, and for today's self-sufficiency. */
  private get usesToday(): boolean {
    return this.energyMode || needsToday(this.config);
  }

  /** W in power mode; today's kWh from the statistics in energy mode. */
  private read(hass: HassLike, config: CardConfig): Readings {
    // Max: plus the "other" consumer, when it is on (other.ts).
    return withOther(config.mode === 'energy' ? readEnergyState(hass, config, this.energy.snapshot) : readState(hass, config), config, translate(languageOf(hass), 'other'));
  }

  private refreshEnergy(): void {
    if (!this.hass || !this.config || !this.usesToday) return;
    this.fetchedFor = this.config;
    void this.energy.refresh(this.hass, this.config);
  }

  connectedCallback(): void {
    super.connectedCallback();
    clearInterval(this.refreshTimer);
    this.refreshTimer = setInterval(() => this.refreshEnergy(), ENERGY_REFRESH_MS);
    // Shown again (e.g. back from another view): the totals may be hours old.
    this.refreshEnergy();
  }

  protected willUpdate(changed: PropertyValues): void {
    if (!this.hass || !this.config) return;
    // A new config, or a new day, fetches today's totals again; the 5-minute timer does the rest.
    if (this.usesToday && (this.fetchedFor !== this.config || this.energy.dayChanged(this.hass))) this.refreshEnergy();
    if (!this.ranker || !(changed.has('hass') || changed.has('config') || changed.has('energyRev'))) return;
    const values: Record<string, number> = {};
    // Unavailable consumers are left out, so they never take a slot.
    // Children hang off their parent and never take a slot of their own.
    // Max: except the ones shown while idle, which keep their place with a dash (idle.ts).
    const always = idleShown(this.config);
    let known = false;
    for (const c of this.read(this.hass, this.config).consumers) {
      if (c.parent) continue;
      if (c.w !== null) known = true;
      if (c.w !== null || always.has(c.id)) values[c.id] = c.w ?? 0;
    }
    // Until today's totals arrive (or right after midnight) energy mode has no values: ranking then would
    // empty the slots and make the first real values wait sort_hold to come back.
    if (this.energyMode && !known) return;
    this.visible = this.ranker.update(values, Date.now());
  }

  /** Max: the language of the logged-in user, and one of the card's own texts in it (i18n). */
  private get language(): string { return languageOf(this.hass); }
  private text(key: Key): string { return translate(this.language, key); }

  private moreInfo(entityId: string | undefined): void {
    if (!entityId) return;
    this.dispatchEvent(new CustomEvent('hass-more-info', { detail: { entityId }, bubbles: true, composed: true }));
  }

  private runAction(action: ActionConfig, fallbackEntity: string | undefined): void {
    // Max: Home Assistant asks for the confirmation and runs what the card has no code for (toggle, perform-action, assist).
    if (action.action !== 'none' && (action.confirmation || !['more-info', 'navigate', 'url'].includes(action.action))) {
      const entity = ('entity' in action ? action.entity : undefined) ?? fallbackEntity;
      this.dispatchEvent(new CustomEvent('hass-action', { detail: { config: { entity, tap_action: action }, action: 'tap' }, bubbles: true, composed: true }));
      return;
    }
    switch (action.action) {
      case 'more-info':
        this.moreInfo(action.entity ?? fallbackEntity);
        break;
      case 'navigate':
        if (!action.navigation_path) break;
        history.pushState(null, '', action.navigation_path);
        window.dispatchEvent(new CustomEvent('location-changed', { detail: { replace: false }, bubbles: true, composed: true }));
        break;
      case 'url':
        if (action.url_path) window.open(action.url_path);
        break;
    }
  }

  private startHold(e: PointerEvent, action: ActionConfig, fallbackEntity: string | undefined): void {
    this.cancelHold();
    this.held = false;
    if (e.button) return;
    this.holdTimer = setTimeout(() => {
      this.holdTimer = undefined;
      this.held = true;
      this.runAction(action, fallbackEntity);
    }, HOLD_MS);
  }

  private cancelHold(): void {
    clearTimeout(this.holdTimer);
    this.holdTimer = undefined;
  }

  protected updated(changed: PropertyValues): void {
    super.updated(changed);
    if (!fixIcons(this.renderRoot)) void customElements.whenDefined('ha-icon').then(() => this.requestUpdate());
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.cancelHold();
    clearTimeout(this.tapTimer);
    this.tapTimer = undefined;
    clearInterval(this.refreshTimer);
    this.refreshTimer = undefined;
  }

  /**
   * A path plus, when w > 0, an animated dot along it.
   * Max: a line whose flow would show as 0 counts as idle: dimmed (unless `dim_idle_lines: false`) and without a dot.
   */
  private flow(name: string, d: string, color: string, w: number, opts: { reverse?: boolean; kind?: string; r?: number; idle?: boolean } = {}): SVGTemplateResult {
    const id = `${this.uid}-${name}`;
    const none = showsAsZero(this.config!, w);
    const dimmed = opts.idle || (none && this.config!.dim_idle_lines !== false);
    // Max: with scale_lines the width follows the power, and the dot always stays wider than its line.
    const width = this.config!.scale_lines && !none ? lineWidth(w, this.energyMode) : undefined;
    const dot = !none && !opts.idle
      ? svg`<circle data-dot=${name} r=${Math.max(opts.r ?? 3, width === undefined ? 0 : width / 2 + 1.4)} fill=${color}>
          <animateMotion dur="${dotDuration(w, this.energyMode ? ENERGY_REF_KWH : undefined)}s" repeatCount="indefinite"
            keyPoints=${opts.reverse ? '1;0' : '0;1'} keyTimes="0;1" calcMode="linear">
            <mpath href="#${id}"></mpath>
          </animateMotion>
        </circle>`
      : nothing;
    return svg`<path id=${id} class=${dimmed ? 'flow idle' : 'flow'} data-flow=${opts.kind ?? name} stroke=${color}
      style=${width === undefined ? '' : `stroke-width:${width}`} d=${d}></path>${dot}`;
  }

  /**
   * An icon with text lines over and under it (one font size per line), the whole group centred
   * vertically in the circle.
   */
  private static iconLayout(c: Circle, above: number[], below: number[], scale = 0.55): { iconY: number; size: number; baselines: number[] } {
    const size = c.r * scale;
    const gap = c.r * 0.08;
    // Offsets of each baseline from the top of its block: cap height for the first, line height after.
    const offsets = (sizes: number[]) => sizes.reduce<number[]>((acc, fs, i) => [...acc, i ? acc[i - 1] + fs * 1.25 : fs * 0.72], []);
    const block = (sizes: number[]) => (sizes.length ? offsets(sizes)[sizes.length - 1] + gap : 0);
    const top = c.y - (block(above) + size + block(below)) / 2;
    const iconY = top + block(above);
    const baselines = [
      ...offsets(above).map((o) => top + o),
      ...offsets(below).map((o) => iconY + size + gap + o),
    ];
    return { iconY, size, baselines };
  }

  private icon(c: Circle, icon: string, color: string | undefined, layout: { iconY: number; size: number }): SVGTemplateResult {
    const { iconY, size: s } = layout;
    return svg`<foreignObject x=${c.x - s / 2} y=${iconY} width=${s} height=${s}>
      ${html`<ha-icon .icon=${icon} style=${color ? `color:${color}` : ''}></ha-icon>`}
    </foreignObject>`;
  }

  /**
   * The event handlers of one circle: tap, long press and double tap. Without actions a tap opens `entity`.
   * `key` tells the circle from the others, `holdEntity` is what the long press and the double tap open.
   */
  private taps(key: string, entity: string | undefined, actions: ActionsConfig | undefined, holdEntity?: string) {
    const pick = (a: ActionConfig | undefined) => (a && a.action !== 'none' ? a : undefined);
    const hold = pick(actions?.hold_action);
    const double = pick(actions?.double_tap_action);
    const runTap = () => (actions?.tap_action ? this.runAction(actions.tap_action, entity) : this.moreInfo(entity));
    const tap = (e: Event) => {
      // The click that ends a hold is not a tap.
      if (hold && this.held) { this.held = false; return; }
      const pending = this.pendingTap;
      clearTimeout(this.tapTimer);
      this.tapTimer = undefined;
      this.pendingTap = undefined;
      // Fork: a tap on a line's own tap zone opens that line's entity, at once (tap-zones.ts).
      const zone = tappedEntity(e);
      if (zone) { if (pending) pending.run(); this.moreInfo(zone); return; }
      // A tap on another node is no second tap: the one that was waiting acts now.
      if (pending && pending.key !== key) pending.run();
      if (!double) { runTap(); return; }
      // With a double tap action, a tap waits to see whether a second one follows.
      if (pending?.key === key) {
        this.runAction(double, holdEntity ?? entity);
      } else {
        this.pendingTap = { key, run: runTap };
        this.tapTimer = setTimeout(() => { this.tapTimer = undefined; this.pendingTap = undefined; runTap(); }, DOUBLE_TAP_MS);
      }
    };
    return {
      hold, tap,
      down: hold ? (e: PointerEvent) => this.startHold(e, hold, holdEntity ?? entity) : undefined,
      up: hold ? () => this.cancelHold() : undefined,
      menu: hold ? (e: Event) => { if (this.holdTimer !== undefined || this.held) e.preventDefault(); } : undefined,
    };
  }

  private node(
    kind: string, entity: string | undefined, c: Circle, color: string, lines: Line[],
    opts: {
      label?: string; labelSize?: number; labelBelow?: boolean;
      /** Where the label goes when neither above nor below the circle. */
      labelAt?: Label; icon?: string; iconColor?: string; iconScale?: number;
      /** How many of the lines go above the icon (default 0: icon on top). */
      linesAboveIcon?: number; title?: string; fontSize?: number; strokeWidth?: number;
      /** Name shown in a floating label while the pointer is over the circle. */
      hoverName?: string;
      /** Actions of a tap (default: more-info of the entity), a long press and a double tap (default: nothing). */
      actions?: ActionsConfig;
      /** The entity that a long press and a double tap fall back to (default: the circle's own). */
      holdEntity?: string;
      /** Tells this node from the others of its kind (default: the entity). */
      nodeKey?: string;
      /** Max: drawn dimmed, for a consumer that is shown while idle. */
      idle?: boolean;
      /** Max: turns the border into a gauge filled to this many percent, clockwise from the top. */
      gauge?: number;
      /** Max: a short text to the right of the icon. */
      iconText?: string;
    } = {},
  ): SVGTemplateResult {
    const fs = opts.fontSize ?? 10;
    const withIcon = !!opts.icon;
    const lh = fs * 1.25;
    const above = Math.min(opts.linesAboveIcon ?? 0, lines.length);
    const sizes = lines.map((l) => l.size ?? fs);
    const layout = withIcon ? PowerFlowMultiCard.iconLayout(c, sizes.slice(0, above), sizes.slice(above), opts.iconScale) : undefined;
    const lineY = (i: number) => (layout ? layout.baselines[i] : c.y - ((lines.length - 1) * lh) / 2 + fs * 0.35 + i * lh);
    const labelY = opts.labelBelow ? c.y + c.r + 12 : c.y - c.r - 6;
    const label: Label = opts.labelAt ?? { x: c.x, y: labelY, anchor: 'middle' };
    if (opts.label) this.labelRects.push(labelRect(label, opts.label.length, opts.labelSize ?? 10));
    // Max: the icon moves left to make room for a text beside it.
    const beside = layout && opts.iconText ? iconAndText(c.x, layout.size, opts.iconText, 10) : undefined;
    const circ = 2 * Math.PI * c.r;
    const hover = opts.hoverName;
    const { hold, tap, down, up, menu } = this.taps(`${kind}:${opts.nodeKey ?? entity ?? ''}`, entity, opts.actions, opts.holdEntity);
    const leave = hold || hover ? () => { this.cancelHold(); if (hover) this.hovered = undefined; } : undefined;
    return svg`<g data-node=${kind} ?data-idle=${opts.idle} @click=${tap}
      @pointerdown=${down}
      @pointerup=${up}
      @pointercancel=${up}
      @contextmenu=${menu}
      @pointerenter=${hover ? () => { this.hovered = { name: hover, c }; } : undefined}
      @pointerleave=${leave}>
      <title>${opts.title ?? opts.label ?? entity ?? kind}</title>
      <circle class=${opts.gauge === undefined ? 'bg' : 'bg gauge'} cx=${c.x} cy=${c.y} r=${c.r} stroke=${color} stroke-width=${opts.strokeWidth ?? 2}></circle>
      ${opts.gauge ? svg`<circle data-gauge cx=${c.x} cy=${c.y} r=${c.r} fill="none" stroke=${color} stroke-width=${opts.strokeWidth ?? 2}
          stroke-dasharray="${(Math.min(100, opts.gauge) / 100) * circ} ${circ}" transform="rotate(-90 ${c.x} ${c.y})"></circle>` : nothing}
      ${layout ? this.icon(beside ? { ...c, x: beside.icon } : c, opts.icon!, opts.iconColor ?? color, layout) : nothing}
      ${beside ? svg`<text class="value" data-icon-text x=${beside.text} y=${layout!.iconY + layout!.size / 2 + 3.6} font-size="10">${opts.iconText}</text>` : nothing}
      ${lines.map((l, i) => svg`<text class="value" x=${c.x} y=${lineY(i)} font-size=${l.size ?? fs}
          style=${l.color ? `fill:${l.color}` : ''}>${l.text}</text>`)}
      <!-- Fork: tap zones go over the text, so a tap on the digits lands in them. -->
      ${lines.map((l, i) => (l.entity ? tapZone(c, lineY(i), l.size ?? fs, l.entity, this.hass?.states[l.entity]?.attributes?.friendly_name) : nothing))}
      ${opts.label ? svg`<text class="label" x=${label.x} y=${label.y}
          style=${`text-anchor:${label.anchor}${opts.labelSize ? `;font-size:${opts.labelSize}px` : ''}`}>${opts.label}</text>` : nothing}
    </g>`;
  }

  private outsideLabel(l: Label, text: string): SVGTemplateResult {
    return svg`<text class="label" x=${l.x} y=${l.y} style="text-anchor:${l.anchor}">${text}</text>`;
  }

  /** Floating name above (or, near the top edge, below) the hovered consumer. */
  private hoverLabel(width: number): SVGTemplateResult | typeof nothing {
    const h = this.hovered;
    if (!h) return nothing;
    const size = 11;
    const w = h.name.length * size * 0.58 + 10;
    const above = h.c.y - h.c.r - 6 - size >= 2;
    const y = above ? h.c.y - h.c.r - 6 : h.c.y + h.c.r + 6 + size;
    const x = Math.min(Math.max(h.c.x, w / 2 + 2), width - w / 2 - 2);
    return svg`<g data-hover-name>
      <rect x=${x - w / 2} y=${y - size - 1} width=${w} height=${size + 6} rx="4"></rect>
      <text class="value" x=${x} y=${y} font-size=${size}>${h.name}</text>
    </g>`;
  }

  private homeRing(h: Circle, f: Flows): SVGTemplateResult {
    const circ = 2 * Math.PI * h.r;
    const total = f.solarToHome + f.batteryToHome + f.gridToHome;
    const parts = total > 0
      ? [[f.solarToHome, COLORS.solar], [f.batteryToHome, COLORS.batteryDischarge], [f.gridToHome, COLORS.gridImport]] as const
      : [];
    let offset = 0;
    return svg`
      <circle class="ring-bg" cx=${h.x} cy=${h.y} r=${h.r} stroke-width="4"></circle>
      ${parts.map(([w, color]) => {
        const len = (w / total) * circ;
        const seg = svg`<circle cx=${h.x} cy=${h.y} r=${h.r} fill="none" stroke=${color} stroke-width="4"
          stroke-dasharray="0 ${offset} ${len} ${circ}" transform="rotate(-90 ${h.x} ${h.y})"></circle>`;
        offset += len;
        return seg;
      })}`;
  }

  /** Fork: home's outer ring with the consumers' arcs first and the sources sharing the rest (home-ring.ts). */
  private homeMixRing(h: Circle, f: Flows, consumers: Readings['consumers'], homeW: number | null): SVGTemplateResult {
    const circ = 2 * Math.PI * h.r;
    const arcs = homeArcs([{ w: f.solarToHome, color: COLORS.solar }, { w: f.batteryToHome, color: COLORS.batteryDischarge },
      { w: f.gridToHome, color: COLORS.gridImport }], consumers, homeW);
    let offset = 0;
    return svg`
      <circle class="ring-bg" cx=${h.x} cy=${h.y} r=${h.r} stroke-width="4"></circle>
      ${arcs.map((a) => {
        const len = a.share * circ;
        const seg = svg`<circle data-arc cx=${h.x} cy=${h.y} r=${h.r} fill="none" stroke=${a.color} stroke-width="4"
          stroke-dasharray="0 ${offset} ${len} ${circ}" transform="rotate(-90 ${h.x} ${h.y})"></circle>`;
        offset += len;
        return seg;
      })}`;
  }

  /** Child consumers that are on (above zero and above their own or the global minimum power), or shown while idle (idle.ts). */
  private static activeChildren(r: Readings, cfg: CardConfig): Readings['consumers'] {
    const devices = new Map((cfg.consumers?.devices ?? []).map((d) => [d.entity, d]));
    return r.consumers.filter((c) => c.parent && (showsIdle(cfg, devices.get(c.entity)) || isOn(cfg, devices.get(c.entity), c.w)));
  }

  /**
   * Inner ring with one arc per part, each as long as the part's share of total: children on a
   * parent consumer, or the visible consumers on home. Whatever the parts don't cover stays grey.
   */
  private shareRing(c: Circle, total: number, parts: Readings['consumers'], kind = 'child', inset = 5): SVGTemplateResult {
    const rr = c.r - inset;
    const circ = 2 * Math.PI * rr;
    let offset = 0;
    return svg`<g data-ring=${kind} pointer-events="none">
      <circle class="ring-bg" cx=${c.x} cy=${c.y} r=${rr} stroke-width="3"></circle>
      ${parts.map((k) => {
        const len = Math.min(Math.max((k.w ?? 0) / total, 0) * circ, circ - offset);
        const seg = svg`<circle cx=${c.x} cy=${c.y} r=${rr} fill="none" stroke=${k.color} stroke-width="3"
          stroke-dasharray="0 ${offset} ${len} ${circ}" transform="rotate(-90 ${c.x} ${c.y})"></circle>`;
        offset += len;
        return seg;
      })}
    </g>`;
  }

  /** Child consumers as small pills on their visible parent, placed clear of everything already drawn. */
  private childPills(
    g: Geometry, cfg: CardConfig, on: Readings['consumers'], visible: Readings['consumers'], slots: Slot[], vb: { width: number; height: number },
    shown: { costPill?: Circle; solarPills: Circle[]; bankPills: Circle[]; hasSolar: boolean; hasBattery: boolean; hasLowCarbon: boolean; solarName: NameMode; batteryName: NameMode },
    paths: SVGTemplateResult[], nodes: SVGTemplateResult[],
    fmtFor: (entity: string) => (w: number | null) => string,
  ): Circle[] {
    const placed: Circle[] = [];
    if (!on.length) return placed;

    const { solar, battery, lowCarbon, grid, home } = g.nodes;
    const { solarPills, bankPills, hasSolar, hasBattery, hasLowCarbon, solarName, batteryName } = shown;
    const obstacles: Obstacles = {
      circles: [grid, home, ...slots, ...(hasSolar ? [solar, ...solarPills] : []), ...(hasBattery ? [battery, ...bankPills] : []),
        ...(hasLowCarbon ? [lowCarbon] : []), ...(shown.costPill ? [shown.costPill] : [])],
      rects: [...this.labelRects,
        ...(hasSolar && solarName === 'outside' ? [labelRect(g.labels.solar, circleName(cfg, 'solar', this.language).length)] : []),
        ...(hasBattery && batteryName === 'outside' ? [labelRect(g.labels.battery, circleName(cfg, 'battery', this.language).length)] : [])],
      segments: [...g.fixedRoutes, ...slots.map((s) => g.consumerRoute(s))].flatMap(segments),
    };

    visible.forEach((parent, i) => {
      const p = slots[i];
      on.filter((c) => c.parent === parent.entity).forEach((c, j) => {
        const device = cfg.consumers?.devices.find((d) => d.entity === c.entity);
        const idle = isIdle(cfg, device, c.w);
        // Max: a pill with a secondary value is bigger, so the value fits above the power (secondary-info.ts).
        const second = secondaryText(this.hass!, device?.secondary_info);
        const s = placeSatellite(p, second === undefined ? PILL_R : INFO_PILL_R, obstacles, vb, home);
        obstacles.circles.push(s);
        placed.push(s);
        const d = Math.hypot(s.x - p.x, s.y - p.y);
        const ux = (s.x - p.x) / d;
        const uy = (s.y - p.y) / d;
        const r1 = (v: number) => Math.round(v * 10) / 10;
        obstacles.segments.push({ x0: p.x, y0: p.y, x1: s.x, y1: s.y });
        paths.push(this.flow(`child-${i}-${j}`, `M${r1(p.x + ux * p.r)},${r1(p.y + uy * p.r)} L${r1(s.x - ux * s.r)},${r1(s.y - uy * s.r)}`,
          c.color, c.w ?? 0, { kind: 'child', r: 2, idle }));
        const fmt = fmtFor(c.entity);
        // Max: an idle pill leaves out its zeros, unless it would then be empty (idle.ts).
        const noZero = second !== undefined && hidesZero(cfg, device, c.w);
        const lines: Line[] = noZero ? [] : [{ text: fmt(c.w) }];
        if (second !== undefined) lines.unshift({ text: second, size: smallFont(second, s.r, 13), entity: device?.secondary_info?.entity });
        if (!noZero && cfg.consumers?.show_percent !== false && parent.w && c.w !== null) lines.push(nameLine(`${Math.round(((c.w ?? 0) / parent.w) * 100)}%`, 7));
        nodes.push(this.node('child', this.deviceEntity(cfg, c.entity), s, c.color, lines,
          { title: `${c.name}: ${fmt(c.w)}${second === undefined ? '' : ` · ${second}`}`, fontSize: this.energyMode ? pillFont(fmt(c.w), s.r, 8) : Math.min(8, s.r * 0.62), strokeWidth: 1.5, idle, actions: device }));
      });
    });
    return placed;
  }

  /** The entity a tap on a consumer opens: its energy counter in energy mode, when it has one; none for the "other" circle. */
  private deviceEntity(cfg: CardConfig, entity: string): string | undefined {
    if (entity === OTHER_ID) return undefined;
    const energy = cfg.mode === 'energy' ? cfg.consumers?.devices.find((d) => d.entity === entity)?.energy : undefined;
    return energy ?? entity;
  }

  private dashboardLink(): unknown {
    if (!this.config?.link_dashboard) return nothing;
    return html`<div class="dashboard-link" data-link="energy" role="link" tabindex="0"
      @click=${() => this.runAction({ action: 'navigate', navigation_path: '/energy' }, undefined)}>${this.text('energy_dashboard')} ${linkArrow(this.language)}</div>`;
  }

  protected render() {
    if (!this.config || !this.hass) return nothing;
    const cfg = this.config;
    const energy = cfg.mode === 'energy';
    /** Prefers the energy counter in energy mode, for what a tap opens. */
    const tapEntity = (power: string | undefined, counter: string | undefined) => (energy ? counter ?? power : power);
    const r: Readings = this.read(this.hass, cfg);
    const batteryGrid = cfg.battery?.grid_link !== false;
    const f = computeFlows(totalsFromReadings(r), r.fossilPct, batteryGrid);
    const hasSolar = !!cfg.solar;
    const hasBattery = !!cfg.battery?.banks?.length;
    const hasLowCarbon = !!cfg.low_carbon;
    const solarName = nameMode(cfg.solar);
    const batteryName = nameMode(cfg.battery);

    this.labelRects = [];
    const consumersById = new Map(r.consumers.map((c) => [c.id, c]));
    const ranked = this.visible.map((id) => consumersById.get(id)).filter((c) => c !== undefined);
    // Max: with fixed_order the ranking only picks which consumers fit; they stand in the order of the settings.
    const visible = cfg.consumers?.fixed_order ? r.consumers.filter((c) => ranked.includes(c)) : ranked;
    const columns = cfg.consumers?.columns ?? 2;
    const g = geometryFor(cfg.layout, cfg.solar_on_top === true);
    // Names go outside the circles when hidden-inside is off; the vertical rows then need more room.
    const namesOutside = cfg.consumers?.show_name !== false && cfg.consumers?.name_inside === false;
    const fullSize = cfg.consumers?.full_size === true;
    const slots = g.slots(visible.length, columns, namesOutside, fullSize);
    const vb = g.viewBox(visible.length, columns, namesOutside, fullSize);

    const deviceOf = (entity: string) => cfg.consumers?.devices.find((d) => d.entity === entity);

    const { grid, solar, battery, home, lowCarbon } = g.nodes;
    const solarActive = cfg.solar?.show_idle_sources || (r.solarTotal ?? 0) >= (energy ? IDLE_SOLAR_KWH : IDLE_SOLAR_W);
    const solarPills = solarActive ? g.solarPills(r.solarSources.length) : [];
    const bankPills = g.bankPills(r.banks.length);
    // Fork: each circle formats power in its own unit (power-units.ts).
    const units = circleUnits(cfg);
    const fmtIn = (u: PowerUnit) => (w: number | null | undefined) => (w === null || w === undefined ? DASH : energy ? formatEnergy(w) : formatPowerIn(w, u));
    const fmt = fmtIn(units.card);
    const homeW = homeTotal(r, cfg);
    // Max: a secondary value above the icon of the grid, solar and home circles, e.g. today's kWh (circle-info.ts).
    const secondLine = (info: SecondaryInfoConfig | undefined, rr: number, dy: number): Line[] => {
      const text = secondaryText(this.hass!, info);
      return text === undefined ? [] : [{ text, size: smallFont(text, rr, dy, 11), entity: info!.entity }];
    };
    const names = { grid: circleName(cfg, 'grid', this.language), lowCarbon: circleName(cfg, 'low_carbon', this.language), solar: circleName(cfg, 'solar', this.language), battery: circleName(cfg, 'battery', this.language) };

    const paths: SVGTemplateResult[] = [];
    if (hasLowCarbon) {
      paths.push(this.flow('lowcarbon-grid', g.flows.lowCarbonGrid, COLORS.lowCarbon, f.lowCarbon));
    }
    paths.push(this.flow('grid-home', g.flows.gridHome, COLORS.gridImport, f.gridToHome));
    if (hasSolar) {
      solarPills.forEach((p, i) => {
        paths.push(this.flow(`solar-src-${i}`, g.solarPillPath(p),
          COLORS.solar, r.solarSources[i].w ?? 0, { kind: 'solar-source', r: 2.5 }));
      });
      paths.push(this.flow('solar-home', g.flows.solarHome, COLORS.solar, f.solarToHome));
      paths.push(this.flow('solar-grid', g.flows.solarGrid, COLORS.gridExport, f.solarToGrid));
    }
    if (hasBattery) {
      bankPills.forEach((p, i) => {
        const w = r.banks[i].w ?? 0;
        const midY = (battery.y + battery.r + p.y - p.r) / 2;
        const sx = battery.x + (p.x - battery.x) * 0.2;
        paths.push(this.flow(`bank-${i}`, `M${sx},${battery.y + battery.r - 1} C${sx},${midY} ${p.x},${midY} ${p.x},${p.y - p.r}`,
          w >= 0 ? COLORS.batteryDischarge : COLORS.batteryCharge, Math.abs(w), { reverse: w > 0, kind: 'bank', r: 2.5 }));
      });
      paths.push(this.flow('battery-home', g.flows.batteryHome, COLORS.batteryDischarge, f.batteryToHome));
      if (batteryGrid) {
        paths.push(this.flow('grid-battery', g.flows.gridBattery,
          f.batteryToGrid > 0 ? COLORS.batteryDischarge : COLORS.gridImport,
          Math.max(f.gridToBattery, f.batteryToGrid), { reverse: f.batteryToGrid > 0 }));
      }
      if (hasSolar) paths.push(this.flow('solar-battery', g.flows.solarBattery, COLORS.batteryCharge, f.solarToBattery));
    }
    visible.forEach((c, i) => {
      paths.push(this.flow(`consumer-${i}`, g.consumerPath(slots[i]), c.color, c.w ?? 0,
        { kind: 'consumer', r: slots[i].r >= 28 ? 2.5 : 2, idle: isIdle(cfg, deviceOf(c.entity), c.w) }));
    });

    const nodes: SVGTemplateResult[] = [];
    if (hasLowCarbon) {
      const lowCarbonName = nameMode(cfg.low_carbon);
      // Max: as percentages, the fossil share (CO₂) goes above the leaf and the low-carbon one below it (circle-info.ts).
      const percent = cfg.low_carbon!.display === 'percentage';
      const shares = percent ? lowCarbonShares(r, energy) : null;
      const lowCarbonLines: Line[] = percent
        ? [{ text: `CO₂ ${shares ? `${shares.fossil}%` : DASH}`, size: 10 }, { text: shares ? `${shares.low}%` : DASH, color: COLORS.lowCarbon }]
        : [{ text: energy ? fmt(r.lowCarbon) : r.fossilPct === null ? DASH : fmtIn(units.lowCarbon)(f.lowCarbon) }];
      nodes.push(this.node('low-carbon', cfg.low_carbon!.entity, lowCarbon, COLORS.lowCarbon, [
        ...lowCarbonLines,
        ...(lowCarbonName === 'inside' ? [nameLine(names.lowCarbon, nameSize(names.lowCarbon, lowCarbon.r, 20, 8))] : []),
      ], {
        label: lowCarbonName === 'outside' ? names.lowCarbon : undefined, icon: 'mdi:leaf', fontSize: 11, strokeWidth: 2.5,
        iconScale: percent ? 0.36 : lowCarbonName === 'inside' ? 0.4 : undefined, linesAboveIcon: percent ? 1 : 0, actions: cfg.low_carbon,
      }));
    }
    const gridEntity = tapEntity(typeof cfg.grid.entity === 'string' ? cfg.grid.entity : cfg.grid.entity.consumption, cfg.grid.energy?.consumption);
    const gridName = nameMode(cfg.grid);
    const gridSecond = secondLine(cfg.grid.secondary_info, grid.r, 28);
    // Max: during an outage the circle is red and says so instead of the two powers (grid-extras.ts).
    const outage = gridOutage(this.hass!, cfg);
    const outageText = this.text('outage');
    nodes.push(this.node('grid', gridEntity, grid, outage ? COLORS.outage : COLORS.gridImport, [
      ...gridSecond,
      ...(outage ? [{ text: outageText, color: COLORS.outage, size: smallFont(outageText, grid.r, 14, 12) }] : [
        { text: `${g.gridArrows.export} ${fmtIn(units.grid)(r.gridExport)}`, color: COLORS.gridExport },
        { text: `${g.gridArrows.import} ${fmtIn(units.grid)(r.gridImport)}`, color: COLORS.gridImport },
      ]),
      ...(gridName === 'inside' ? [nameLine(names.grid, nameSize(names.grid, grid.r, 29, 9))] : []),
    ], {
      label: gridName === 'outside' ? names.grid : undefined, linesAboveIcon: gridSecond.length, labelBelow: true, labelAt: g.labels.grid, icon: outage ? 'mdi:transmission-tower-off' : 'mdi:transmission-tower',
      title: outage ? `${names.grid}: ${outageText}` : undefined,
      fontSize: 11, strokeWidth: 2.5, iconScale: gridSecond.length ? 0.34 : gridName === 'inside' ? 0.4 : 0.5, actions: cfg.grid,
    }));
    // Max: the cost per hour in a small circle next to the grid; energy mode has no "now" (grid-extras.ts).
    const cost = energy ? undefined : costNow(this.hass!, cfg, r.gridImport, r.gridExport);
    const costPill = cost ? g.costPill(gridName === 'outside') : undefined;
    if (cost && costPill) {
      const earning = (cost.perHour ?? 0) < 0;
      const color = earning ? COLORS.gridExport : COLORS.gridImport;
      const text = cost.perHour === null ? DASH : formatCost(cost.perHour);
      const unit = `${cost.currency}/h`;
      // The link stops short when the grid's name is in its way.
      if (gridName !== 'outside' || cfg.layout === 'vertical' && !cfg.solar_on_top) {
        const d = Math.hypot(costPill.x - grid.x, costPill.y - grid.y);
        const at = (dist: number) => `${(grid.x + ((costPill.x - grid.x) / d) * dist).toFixed(1)},${(grid.y + ((costPill.y - grid.y) / d) * dist).toFixed(1)}`;
        paths.push(this.flow('grid-cost', `M${at(grid.r)} L${at(d - costPill.r)}`, color, 0, { idle: true }));
      }
      const price = earning ? cfg.grid.price?.sell : cfg.grid.price?.buy;
      nodes.push(this.node('grid-cost', typeof price === 'string' ? price : undefined, costPill, color,
        [{ text, size: pillFont(text, costPill.r, 10) }, { text: unit, size: Math.min(7, pillFont(unit, costPill.r, 7)), color: NAME_COLOR }],
        { title: `${this.text(earning ? 'earn_now' : 'cost_now')}: ${text.replace('+', '')} ${unit}`, fontSize: 8, strokeWidth: 1.5 }));
    }
    if (hasSolar) {
      const solarSecond = secondLine(cfg.solar!.secondary_info, solar.r, 22);
      // Max: the share of the panels' peak power, as a gauge on the border and a percentage next to the icon.
      const ofPeak = energy ? null : solarShare(cfg.solar!.peak_power, r.solarTotal);
      nodes.push(this.node('solar', tapEntity(cfg.solar!.entity ?? r.solarSources[0]?.entity, cfg.solar!.energy ?? cfg.solar!.sources[0]?.energy), solar, COLORS.solar,
        [...solarSecond, { text: fmtIn(units.solar)(r.solarTotal) }, ...(solarName === 'inside' ? [nameLine(names.solar, nameSize(names.solar, solar.r, 26, 10))] : [])],
        {
          title: ofPeak === null ? names.solar : `${names.solar} · ${ofPeak}% (${cfg.solar!.peak_power} kWp)`,
          icon: 'mdi:solar-power', fontSize: 13, strokeWidth: ofPeak === null ? 2.5 : 4, linesAboveIcon: solarSecond.length,
          gauge: ofPeak ?? undefined, iconText: solarShareText(ofPeak),
          iconScale: solarSecond.length ? 0.4 : solarName === 'inside' ? 0.45 : 0.5, actions: cfg.solar,
        }));
      solarPills.forEach((p, i) => {
        const s = r.solarSources[i];
        // Power shows a missing source as 0 W, as before; energy shows a dash.
        const value = fmtIn(units.solar)(energy ? s.w : s.w ?? 0);
        nodes.push(this.node('solar-source', tapEntity(s.entity, cfg.solar!.sources[i]?.energy), p, COLORS.solar, [{ text: value }],
          { title: `${s.name}: ${fmtIn(units.solar)(s.w)}`, fontSize: energy ? pillFont(value, p.r, 8) : Math.min(8, p.r * 0.62), strokeWidth: 1.5, actions: cfg.solar!.sources[i], nodeKey: String(i) }));
      });
    }
    if (hasBattery) {
      nodes.push(this.node('battery', tapEntity(r.banks[0]?.entity, cfg.battery!.banks[0]?.energy?.discharge), battery, COLORS.batteryDischarge, [
        { text: r.batterySoc === null ? DASH : `${Math.round(r.batterySoc)}%`, entity: batterySocEntity(cfg.battery) },
        // As in power-flow-card-plus: ↑ energy leaving the battery (discharge), ↓ entering it (charge).
        { text: `↑ ${fmtIn(units.battery)(r.batteryDischarge)}`, color: COLORS.batteryDischarge },
        { text: `↓ ${fmtIn(units.battery)(r.batteryCharge)}`, color: COLORS.batteryCharge },
        ...(batteryName === 'inside' ? [nameLine(names.battery, nameSize(names.battery, battery.r, 29, 9))] : []),
      ], {
        title: names.battery, fontSize: 11, strokeWidth: 2.5, icon: batteryIcon(r.batterySoc), iconColor: 'var(--primary-text-color)',
        iconScale: batteryName === 'inside' ? 0.34 : 0.42, linesAboveIcon: 1,
        actions: cfg.battery, holdEntity: cfg.battery!.banks[0]?.soc,
      }));
      bankPills.forEach((p, i) => {
        const b = r.banks[i];
        const bank = cfg.battery!.banks[i];
        const soc = b.soc === null ? DASH : `${Math.round(b.soc)}%`;
        const fmtBank = fmtIn(units.bank(i));
        // Fork: full-size circles get the icon, the power and the name (bank-pills.ts).
        const full = p.r >= FULL_BANK_R;
        const bankNames = bankNameMode(cfg.battery);
        const w = energy ? (b.discharge ?? 0) - (b.charge ?? 0) : b.w;
        // Max: the time to empty or full; on a small circle it takes the place of the charge (battery-time.ts).
        const left = cfg.battery!.show_time && !energy ? timeLeft(capacity(this.hass!, bank.capacity), b.soc, b.w, bank.min_soc) : null;
        const time = left ? durationParts(left.hours) : [];
        const timeColor = left?.charging ? COLORS.batteryCharge : COLORS.batteryDischarge;
        const lines: Line[] = full
          ? [{ text: soc, size: 11, entity: bank.soc }, bankPowerLine(energy && b.discharge === null && b.charge === null ? null : w, fmtBank,
            { discharge: COLORS.batteryDischarge, charge: COLORS.batteryCharge }),
          ...(left ? [{ text: time.join(' '), size: 8, color: timeColor }] : []),
          ...(bankNames === 'inside' ? [insideNameLine(truncate(b.name, 12), NAME_COLOR)] : [])]
          : left ? time.map((text) => ({ text, size: smallFont(text, p.r, time.length > 1 ? 8 : 3, 9), color: timeColor })) : [{ text: soc }];
        nodes.push(this.node('bank', tapEntity(b.entity, bank.energy?.discharge), p, COLORS.batteryDischarge, lines,
          {
            title: energy ? `${b.name}: ${soc} · ↑ ${fmtBank(b.discharge)} · ↓ ${fmtBank(b.charge)}` : `${b.name}: ${soc} · ${fmtBank(b.w)}${left ? ` · ${this.text(left.charging ? 'until_full' : 'until_empty')} ${time.join(' ')}` : ''}`,
            fontSize: full ? 10 : Math.min(10, p.r * 0.62), strokeWidth: full ? 2 : 1.5,
            // With both the time and the name inside there is no room for the icon.
            ...(full && !(left && bankNames === 'inside') ? { icon: batteryIcon(b.soc), iconColor: 'var(--primary-text-color)', iconScale: bankNames === 'inside' || left ? 0.3 : 0.36, linesAboveIcon: 1 } : {}),
            label: full && bankNames === 'below' ? truncate(b.name, 14) : undefined, labelBelow: true,
            actions: bank, holdEntity: bank.soc, nodeKey: String(i),
          }));
      });
    }
    const rings: SVGTemplateResult[] = [];
    const children = PowerFlowMultiCard.activeChildren(r, cfg);
    visible.forEach((c, i) => {
      const s = slots[i];
      // Full-size circles get the icon; grid columns sit closer together, so their names are shorter.
      const big = s.r >= 28;
      // Only full-size circles have room for the name inside.
      const showName = cfg.consumers?.show_name !== false;
      const inside = showName && big && cfg.consumers?.name_inside !== false;
      const outside = showName && !inside;
      const name = truncate(c.name, 11);
      const kids = children.filter((k) => k.parent === c.entity && (k.w ?? 0) > 0);
      if (kids.length && c.w) rings.push(this.shareRing(s, c.w, kids));
      // Fork: a secondary value above the icon on full-size circles, sized like a bank's charge (secondary-info.ts).
      // Max: small circles have no icon, so there it goes above the power.
      const info = cfg.consumers?.devices.find((d) => d.entity === c.entity)?.secondary_info;
      const second = secondaryText(this.hass!, info);
      // Inside the ring of the children's shares there is less room, so a long value shrinks a little.
      const ringed = kids.length > 0 && !!c.w;
      const secondSize = second === undefined || (big && !ringed) ? 11 : big ? smallFont(second, s.r - 5, 17, 11) : smallFont(second, s.r, 8);
      const fmtC = fmtIn(units.device(c.entity));
      // Max: an idle consumer leaves out its "0 W", unless its circle would then be empty (idle.ts).
      const noZero = (big || second !== undefined) && hidesZero(cfg, deviceOf(c.entity), c.w);
      const main: Line[] = [...(noZero ? [] : [{ text: fmtC(c.w) }]), ...(inside ? [nameLine(name, Math.min(9, CONSUMER_NAME_WIDTH / (name.length * 0.55)))] : [])];
      nodes.push(this.node('consumer', this.deviceEntity(cfg, c.entity), s, c.color, second === undefined ? main : [{ text: second, size: secondSize, entity: info?.entity }, ...main], {
        label: outside ? truncate(c.name, s.col === undefined ? 16 : big ? 11 : 9) : undefined, labelSize: big ? undefined : 8,
        hoverName: showName ? undefined : c.name,
        title: `${c.name}: ${fmtC(c.w)}${second === undefined ? '' : ` · ${second}`}`, labelBelow: s.labelBelow,
        iconScale: second === undefined ? (inside ? (noZero ? 0.52 : 0.42) : undefined) : (inside ? (noZero ? 0.42 : 0.3) : (noZero ? 0.48 : 0.36)), linesAboveIcon: second === undefined ? 0 : 1,
        icon: big ? c.icon ?? 'mdi:flash' : undefined, fontSize: big ? 10 : 8, idle: isIdle(cfg, deviceOf(c.entity), c.w), actions: deviceOf(c.entity),
      }));
    });

    const shown = visible.filter((c) => (c.w ?? 0) > 0);
    // Fork: the inner ring (show_consumers) and the consumers in home's outer ring (consumers_in_main_ring) are independent.
    const inMain = cfg.home?.consumers_in_main_ring === true;
    if (cfg.home?.show_consumers !== false && homeW !== null && homeW > 0 && shown.length) rings.push(this.shareRing(home, homeW, shown, 'home', 8));

    const homeTaps = this.taps('home', tapEntity(cfg.home?.entity, cfg.home?.energy) ?? cfg.home?.secondary_info?.entity, cfg.home);
    const homeSecond = secondLine(cfg.home?.secondary_info, home.r - 9, 20);
    // Max: the share of home not taken from the grid, with a small sun, under home's power (self-sufficiency.ts).
    const share = cfg.home?.self_sufficiency;
    const sufficiency = !share ? undefined : energy || share === 'today'
      ? sufficiencyToday(energy ? r : readEnergyState(this.hass!, cfg, this.energy.snapshot), cfg) : sufficiencyNow(f);
    const shareText = sufficiency === undefined ? undefined : sufficiency === null ? DASH : `${sufficiency}%`;
    const homeLayout = PowerFlowMultiCard.iconLayout(home, homeSecond.map((l) => l.size!), shareText ? [13, 10] : [13],
      homeSecond.length ? (shareText ? 0.34 : 0.42) : 0.5);
    const childCircles = this.childPills(g, cfg, children, visible, slots, vb, { costPill, solarPills, bankPills, hasSolar, hasBattery, hasLowCarbon, solarName, batteryName }, paths, nodes, (entity) => fmtIn(units.device(entity)));

    // Trim the empty band above the topmost circle or name, e.g. when no name sits above the drawing.
    // Solar pills count even while hidden, so the card does not change size as solar goes idle.
    const topmost = [grid, home, ...(hasLowCarbon ? [lowCarbon] : []), ...(hasSolar ? [solar, ...g.solarPills(r.solarSources.length)] : []),
      ...(hasBattery ? [battery, ...bankPills] : [])].map((c) => c.y - c.r);
    if (hasSolar && solarName === 'outside') topmost.push(labelRect(g.labels.solar, names.solar.length).y0);
    if (hasBattery && batteryName === 'outside') topmost.push(labelRect(g.labels.battery, names.battery.length).y0);
    const top = Math.max(0, Math.floor(Math.min(...topmost, ...this.labelRects.map((l) => l.y0)) - TOP_MARGIN));

    // Fork: the horizontal drawing ends just past the rightmost thing drawn (fit-width.ts).
    const outside = [...(hasSolar && solarName === 'outside' ? [labelRect(g.labels.solar, names.solar.length)] : []),
      ...(hasBattery && batteryName === 'outside' ? [labelRect(g.labels.battery, names.battery.length)] : [])];
    const width = cfg.layout === 'vertical' ? vb.width : fittedWidth(vb.width, [grid, home, ...(hasLowCarbon ? [lowCarbon] : []),
      ...(hasSolar ? [solar, ...g.solarPills(r.solarSources.length)] : []), ...(hasBattery ? [battery, ...bankPills] : []),
      ...g.slots(reservedConsumers(cfg), columns, namesOutside, fullSize), ...slots, ...childCircles], [...this.labelRects, ...outside]);
    const height = fittedHeight(vb.height, hasBattery ? bankPills : [], this.labelRects);

    return html`<ha-card>
      <svg viewBox="0 ${top} ${width} ${height - top}" xmlns="http://www.w3.org/2000/svg" class=${cfg.bold ? 'bold' : ''}>
        ${hasSolar && solarName === 'outside' ? this.outsideLabel(g.labels.solar, names.solar) : nothing}
        ${hasBattery && batteryName === 'outside' ? this.outsideLabel(g.labels.battery, names.battery) : nothing}
        ${paths}
        ${inMain ? this.homeMixRing(home, f, shown, homeW) : this.homeRing(home, f)}
        <!-- Max: with no entity of its own, home opens its secondary value. -->
        <g data-node="home" @click=${homeTaps.tap} @pointerdown=${homeTaps.down} @pointerup=${homeTaps.up} @pointercancel=${homeTaps.up}
          @pointerleave=${homeTaps.up} @contextmenu=${homeTaps.menu}>
          <title>${this.text('home')}${shareText ? ` · ${this.text('self_sufficiency')} (${this.text(energy || share === 'today' ? 'today' : 'now')}): ${shareText}` : ''}</title>
          <circle class="bg" cx=${home.x} cy=${home.y} r=${home.r - 2}></circle>
          ${this.icon(home, 'mdi:home', undefined, homeLayout)}
          ${homeSecond.map((l) => svg`<text class="value" x=${home.x} y=${homeLayout.baselines[0]} font-size=${l.size}>${l.text}</text>
            ${tapZone(home, homeLayout.baselines[0], l.size!, l.entity!, this.hass?.states[l.entity!]?.attributes?.friendly_name)}`)}
          <text class="value" x=${home.x} y=${homeLayout.baselines[homeSecond.length]} font-size="13">${fmtIn(units.home)(homeFigure(homeW, r.consumers.filter((c) => c.id !== OTHER_ID), cfg.home?.subtract_consumers))}</text>
          ${shareText ? svg`<g data-self-sufficiency>
            ${this.icon({ x: home.x - shareText.length * 2.75 - 1.5, y: 0, r: 0 }, 'mdi:white-balance-sunny', COLORS.solar, { iconY: homeLayout.baselines[homeSecond.length + 1] - 8, size: 9 })}
            <text class="value" x=${home.x + 5} y=${homeLayout.baselines[homeSecond.length + 1]} font-size="10">${shareText}</text>
          </g>` : nothing}
        </g>
        ${nodes}
        ${rings}
        ${this.hoverLabel(width)}
      </svg>
      ${this.dashboardLink()}
    </ha-card>`;
  }
}

if (!customElements.get('power-flow-multi-card-max')) {
  customElements.define('power-flow-multi-card-max', PowerFlowMultiCard);
}

declare global {
  interface Window { customCards?: { type: string; name: string; description?: string; preview?: boolean }[] }
}
window.customCards = window.customCards ?? [];
if (!window.customCards.some((c) => c.type === 'power-flow-multi-card-max')) {
  window.customCards.push({
    type: 'power-flow-multi-card-max',
    name: 'Power Flow Multi Card Max',
    description: 'Power flow with multiple solar sources, battery banks and ranked consumers',
  });
}
