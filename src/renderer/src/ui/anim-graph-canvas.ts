import {
  ANY_STATE,
  clipsOf,
  EMPTY_ANIM_STATES,
  type AnimState,
  type AnimStates,
} from '../../../shared/anim-graph';
import { moveNode, type GraphNode } from '../core/anim-graph-edits';
import { shortPath } from './asset-field';
import { h } from './dom';
import { startPointerDrag } from './pointer-drag';
import { nameOf } from './project-entries';

/** In the units of the positions in the graph, which are CSS pixels while nothing is zoomed. */
type Point = [number, number];

export type GraphSelection =
  { kind: 'node'; node: GraphNode } | { kind: 'transition'; index: number } | null;

export interface GraphCanvasActions {
  select(target: GraphSelection): void;
  move(node: GraphNode, position: Point): void;
  /** Makes a transition to a state. */
  connect(from: GraphNode, to: number): void;
  /** A state was double-clicked. */
  rename(): void;
  /** @param at Where the menu was opened in the graph. */
  showMenu(target: GraphSelection, event: MouseEvent, at: Point): void;
}

export const NODE_SIZE: Readonly<Point> = [150, 40];

/** Nodes that are dragged land on multiples of this. */
const GRID = 10;
/** The distance between the lines of transitions that join the same two states. */
const LINE_GAP = 14;
const ZOOM_RANGE = { min: 0.25, max: 2 };
const ZOOM_SPEED = 0.0015; // for each pixel scrolled
const MARGIN_PX = 40;
const DRAG_TOLERANCE_PX = 3;

const SVG = 'http://www.w3.org/2000/svg';

/**
 * Draws the states of an animation graph as boxes and its transitions as arrows between them. Boxes
 * are dragged to move them, and their handle to another box to make a transition. Dragging the
 * space around them moves the view, and the mouse wheel zooms it.
 */
export class AnimGraphCanvas {
  readonly element = h('div', { class: 'graph-canvas', attrs: { tabindex: '-1' } });
  private readonly lines = shape('svg', { class: 'graph-lines', 'aria-hidden': 'true' });
  private readonly world = h('div', { class: 'graph-world' });
  /** The one for all states, and after it those of the states. */
  private readonly nodes: HTMLElement[] = [];
  private graph: Readonly<AnimStates> = EMPTY_ANIM_STATES;
  private selection: GraphSelection = null;
  private isMissing: (clip: string) => boolean = () => false;
  /** Offset from the canvas centre, so resizing the dock keeps the same point in view. */
  private pan: Point = [0, 0];
  private zoom = 1;
  private moving: { node: GraphNode; position: Point } | null = null;
  private connecting: { from: GraphNode; to: Point; target: number | null } | null = null;

  constructor(private readonly actions: GraphCanvasActions) {
    this.world.append(this.lines);
    this.element.append(this.world);
    this.element.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    this.element.addEventListener('click', (e) => {
      // With the keyboard. The mouse selects when it is pressed, and may have connected states since.
      const target = this.targetOf(e.target);
      if (e.detail === 0 && target) this.actions.select(target);
    });
    this.element.addEventListener('dblclick', (e) => {
      if (this.targetOf(e.target)?.kind === 'node') this.actions.rename();
    });
    this.element.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const target = this.targetOf(e.target);
      this.actions.select(target);
      this.actions.showMenu(target, e, this.pointAt(e));
    });
    this.element.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
  }

  /** @param isMissing Tells whether the project does not have a clip. */
  show(
    graph: Readonly<AnimStates>,
    selection: GraphSelection,
    isMissing: (clip: string) => boolean,
  ): void {
    this.graph = graph;
    this.selection = selection;
    this.isMissing = isMissing;
    this.draw();
  }

  /** Moves the view so that the whole graph is in it. */
  frame(): void {
    const { width, height } = this.element.getBoundingClientRect();
    if (width === 0 || height === 0) return;
    const positions = [this.graph.anyPosition, ...this.graph.states.map((s) => s.position)];
    const range = (axis: 0 | 1): { middle: number; size: number } => {
      const values = positions.map((position) => position[axis]);
      const min = Math.min(...values);
      const max = Math.max(...values) + NODE_SIZE[axis];
      return { middle: (min + max) / 2, size: max - min };
    };
    const [x, y] = [range(0), range(1)];
    const fitting = Math.min((width - 2 * MARGIN_PX) / x.size, (height - 2 * MARGIN_PX) / y.size);
    this.zoom = Math.max(ZOOM_RANGE.min, Math.min(1, fitting));
    this.pan = [-x.middle * this.zoom, -y.middle * this.zoom];
    this.applyView();
  }

  /** The point of the graph that is in the middle of the view. */
  get centre(): Point {
    return [-this.pan[0] / this.zoom, -this.pan[1] / this.zoom];
  }

  private pointAt({ clientX, clientY }: { clientX: number; clientY: number }): Point {
    const { left, top, width, height } = this.element.getBoundingClientRect();
    const [x, y] = this.pan;
    return [
      (clientX - left - width / 2 - x) / this.zoom,
      (clientY - top - height / 2 - y) / this.zoom,
    ];
  }

  // --- Mouse -----------------------------------------------------------------------------

  private targetOf(target: EventTarget | null): GraphSelection {
    if (!(target instanceof Element)) return null;
    const node = target.closest<HTMLElement>('.graph-node')?.dataset['node'];
    if (node !== undefined) return { kind: 'node', node: node === 'any' ? 'any' : Number(node) };
    const index = target.closest<SVGElement>('.graph-line')?.dataset['index'];
    return index === undefined ? null : { kind: 'transition', index: Number(index) };
  }

  private onPointerDown(e: PointerEvent): void {
    const target = this.targetOf(e.target);
    if (e.button === 1 || (e.button === 0 && !target)) this.startPanning(e);
    if (e.button !== 0 || !target) return;
    const box = (e.target as Element).closest<HTMLElement>('.graph-handle, .graph-node');
    if (target.kind === 'node' && box?.classList.contains('graph-handle')) {
      this.startConnecting(e, box, target.node);
      return;
    }
    this.actions.select(target);
    if (target.kind === 'node' && box) this.startMoving(e, box, target.node);
  }

  /** Clicking the empty space without moving the mouse selects nothing. */
  private startPanning(e: PointerEvent): void {
    e.preventDefault();
    this.element.focus({ preventScroll: true });
    let isClick = e.button === 0;
    startPointerDrag(this.element, e, {
      move: (dx, dy, ev) => {
        isClick &&= !isDrag(e, ev);
        this.pan = [this.pan[0] + dx, this.pan[1] + dy];
        this.applyView();
      },
      end: () => {
        if (isClick) this.actions.select(null);
      },
    });
  }

  private startMoving(e: PointerEvent, box: HTMLElement, node: GraphNode): void {
    const from = this.pointAt(e);
    const before = positionOf(this.graph, node);
    startPointerDrag(box, e, {
      move: (_dx, _dy, ev) => {
        if (!this.moving && !isDrag(e, ev)) return;
        const to = this.pointAt(ev);
        const along = (axis: 0 | 1): number =>
          Math.round((before[axis] + to[axis] - from[axis]) / GRID) * GRID;
        this.moving = { node, position: [along(0), along(1)] };
        this.draw();
      },
      end: () => {
        const { moving } = this;
        this.moving = null;
        if (moving) this.actions.move(node, moving.position);
      },
    });
  }

  private startConnecting(e: PointerEvent, handle: HTMLElement, from: GraphNode): void {
    startPointerDrag(handle, e, {
      move: (_dx, _dy, ev) => {
        const to = this.pointAt(ev);
        const state = stateAt(this.graph, to);
        this.connecting = { from, to, target: state === from ? null : state };
        this.draw();
      },
      end: () => {
        const target = this.connecting?.target ?? null;
        this.connecting = null;
        this.draw();
        if (target !== null) this.actions.connect(from, target);
      },
    });
  }

  /** Zooms, keeping the point under the mouse where it is. */
  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    const [x, y] = this.pointAt(e);
    const zoom = this.zoom * Math.exp(-e.deltaY * ZOOM_SPEED);
    const before = this.zoom;
    this.zoom = Math.max(ZOOM_RANGE.min, Math.min(ZOOM_RANGE.max, zoom));
    const change = before - this.zoom;
    this.pan = [this.pan[0] + x * change, this.pan[1] + y * change];
    this.applyView();
  }

  // --- Drawing ---------------------------------------------------------------------------

  private applyView(): void {
    const [x, y] = this.pan;
    this.world.style.transform = `translate(${x}px, ${y}px) scale(${this.zoom})`;
    this.element.style.backgroundPosition = `calc(50% + ${x}px) calc(50% + ${y}px)`;
    this.element.style.backgroundSize = `${2 * GRID * this.zoom}px ${2 * GRID * this.zoom}px`;
  }

  private draw(): void {
    const { moving } = this;
    const graph = moving ? moveNode(this.graph, moving.node, moving.position) : this.graph;
    this.drawLines(graph);
    // The elements stay, so that the one with the keyboard focus, or that is dragged, keeps it.
    const count = graph.states.length + 1;
    for (const node of this.nodes.splice(count)) node.remove();
    while (this.nodes.length < count) {
      const node = newNode(this.nodes.length === 0 ? 'any' : this.nodes.length - 1);
      this.nodes.push(node);
      this.world.append(node);
    }
    for (const [i, element] of this.nodes.entries()) {
      this.drawNode(element, graph, i === 0 ? 'any' : i - 1);
    }
  }

  private drawNode(element: HTMLElement, graph: Readonly<AnimStates>, node: GraphNode): void {
    const state = node === 'any' ? null : graph.states[node]!;
    const { selection } = this;
    const isSelected = selection?.kind === 'node' && selection.node === node;
    const isStart = state !== null && graph.start === state.name;
    const missing = state ? clipsOf([state]).find((clip) => this.isMissing(clip)) : undefined;
    const [x, y] = positionOf(graph, node);
    element.style.left = `${x}px`;
    element.style.top = `${y}px`;
    element.classList.toggle('selected', isSelected);
    element.classList.toggle('start', isStart);
    element.classList.toggle('missing', missing !== undefined);
    element.classList.toggle('target', this.connecting?.target === node);
    element.setAttribute('aria-pressed', String(isSelected));
    const name = state?.name ?? 'Any State';
    element.setAttribute('aria-label', isStart ? `${name}, start` : name);

    const [title, detail] = element.children;
    title!.textContent = name;
    if (missing !== undefined) detail!.textContent = `Missing: ${nameOf(shortPath(missing))}`;
    else detail!.textContent = state ? whatItPlays(state) : '';
    element.title = isStart ? 'The graph starts with this state' : '';
  }

  private drawLines(graph: Readonly<AnimStates>): void {
    const { selection, connecting } = this;
    const lines = graph.transitions.map((_, index) => {
      const isSelected = selection?.kind === 'transition' && selection.index === index;
      const line = arrow(...lineOf(graph, index));
      line.classList.toggle('selected', isSelected);
      line.dataset['index'] = String(index);
      return line;
    });
    // The selected one over the others where they cross.
    lines.sort((a, b) => Number(a.matches('.selected')) - Number(b.matches('.selected')));
    if (connecting) {
      const line = arrow(middleOf(graph, connecting.from), connecting.to);
      line.classList.add('new');
      lines.push(line);
    }
    this.lines.replaceChildren(...lines);
  }
}

function whatItPlays({ clip, blend }: Readonly<AnimState>): string {
  if (blend) return `Blend of ${blend.clips.length} ${blend.clips.length === 1 ? 'clip' : 'clips'}`;
  return clip === null ? 'No clip' : nameOf(shortPath(clip));
}

// --- Where things are --------------------------------------------------------------------------

/** The state that is drawn at a point, or null if there is none. */
export function stateAt(graph: Readonly<AnimStates>, [x, y]: Point): number | null {
  const [width, height] = NODE_SIZE;
  const index = graph.states.findLastIndex(({ position }) => {
    const [left, top] = position;
    return x >= left && x <= left + width && y >= top && y <= top + height;
  });
  return index < 0 ? null : index;
}

/**
 * The ends of the line of a transition, which goes from the middle of one box to that of another.
 * Transitions that join the same two states are next to each other.
 */
export function lineOf(graph: Readonly<AnimStates>, index: number): [from: Point, to: Point] {
  const { from, to } = graph.transitions[index]!;
  const [x1, y1] = middleOf(graph, nodeNamed(graph, from));
  const [x2, y2] = middleOf(graph, nodeNamed(graph, to));
  const same = graph.transitions.flatMap((t, i) => (t.from === from && t.to === to ? [i] : []));
  const hasOpposite = graph.transitions.some((t) => t.from === to && t.to === from);
  // To its own right, so that those in the other direction are on the other side of the middle.
  const rank = same.indexOf(index) + (hasOpposite ? 0.5 : (1 - same.length) / 2);
  const length = Math.hypot(x2 - x1, y2 - y1) || 1;
  const dx = (-(y2 - y1) / length) * rank * LINE_GAP;
  const dy = ((x2 - x1) / length) * rank * LINE_GAP;
  return [
    [x1 + dx, y1 + dy],
    [x2 + dx, y2 + dy],
  ];
}

function nodeNamed(graph: Readonly<AnimStates>, name: string): GraphNode {
  return name === ANY_STATE ? 'any' : graph.states.findIndex((state) => state.name === name);
}

function positionOf(graph: Readonly<AnimStates>, node: GraphNode): Point {
  return node === 'any' ? graph.anyPosition : (graph.states[node]?.position ?? [0, 0]);
}

function middleOf(graph: Readonly<AnimStates>, node: GraphNode): Point {
  const [x, y] = positionOf(graph, node);
  return [x + NODE_SIZE[0] / 2, y + NODE_SIZE[1] / 2];
}

function isDrag(from: PointerEvent, to: PointerEvent): boolean {
  return Math.hypot(to.clientX - from.clientX, to.clientY - from.clientY) > DRAG_TOLERANCE_PX;
}

// --- Elements ----------------------------------------------------------------------------------

function newNode(node: GraphNode): HTMLElement {
  const handle = h('span', {
    class: 'graph-handle',
    title: 'Drag this to another state to make a transition',
  });
  const element = h(
    'button',
    { class: 'graph-node', dataset: { node: String(node) }, attrs: { type: 'button' } },
    h('span', { class: 'graph-node-name' }),
    h('span', { class: 'graph-node-clip' }),
    handle,
  );
  element.style.width = `${NODE_SIZE[0]}px`;
  element.style.height = `${NODE_SIZE[1]}px`;
  element.classList.toggle('any', node === 'any');
  return element;
}

/** A line with its arrow in the middle, where no box hides it, and a wider one to click on. */
function arrow([x1, y1]: Point, [x2, y2]: Point): SVGGElement {
  const d = `M${x1} ${y1}L${x2} ${y2}`;
  const angle = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
  const transform = `translate(${(x1 + x2) / 2} ${(y1 + y2) / 2}) rotate(${angle})`;
  const group = shape('g', { class: 'graph-line' });
  group.append(
    shape('path', { class: 'graph-line-hit', d }),
    shape('path', { class: 'graph-line-path', d }),
    shape('path', { class: 'graph-line-head', d: 'M-5 -6L6 0L-5 6Z', transform }),
  );
  return group;
}

function shape<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attributes: Record<string, string>,
): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  return element;
}
