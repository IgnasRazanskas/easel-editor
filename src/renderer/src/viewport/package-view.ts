import { Color, Entity, Vec3 as PcVec3, type AppBase, type Layer } from 'playcanvas';
import type { Editor } from '../core/editor';
import type { Vec3 } from '../core/math';
import type {
  Color as DrawColor,
  Draw,
  Hit,
  HitOptions,
  ToolPointer,
} from '../extensions/editor-api';
import { isMenuOpen } from '../ui/context-menu';
import { isTyping } from '../ui/dom';
import { pointAt, type DrawnMesh, type DrawnMeshes } from './drawn-meshes';
import { rayMesh } from './vertex-snap';
import type { ViewProjection } from './view-projection';

/** What the scene view tells the tool of a package that is active. Nothing in here throws. */
export interface PackageToolHandlers {
  readonly cursor: string;
  pointerDown(pointer: ToolPointer): void;
  pointerMove(pointer: ToolPointer): void;
  pointerUp(pointer: ToolPointer): void;
  cancel(): void;
  /** @returns Whether the tool used the key. */
  keyDown(event: KeyboardEvent): boolean;
  /** @returns Whether the tool used the wheel. */
  wheel(steps: number, pointer: ToolPointer): boolean;
  draw(draw: Draw): void;
}

export interface PackageViewOptions {
  editor: Editor;
  app: AppBase;
  view: ViewProjection;
  meshes: DrawnMeshes;
  canvas: HTMLCanvasElement;
  container: HTMLElement;
  /** Drawn over the scene. */
  layer: Layer;
  /** The camera flies with the keys now. */
  isNavigating: () => boolean;
}

const DEFAULT_COLOR = new Color(1, 1, 1);

/**
 * The part of the scene view that packages use: the tool of a package that is active takes the left
 * mouse button, and packages can draw over the scene and ask what is under a point.
 */
export class PackageView {
  /** Lies over the canvas, for elements of packages. */
  readonly element = document.createElement('div');
  private readonly labels = document.createElement('div');
  private readonly drawings = new Set<(draw: Draw) => void>();
  private readonly abort = new AbortController();
  private _tool: PackageToolHandlers | null = null;
  /** The pointer that holds the left button down for the tool. */
  private pressed: number | null = null;
  /** The drawn meshes of this frame, which a tool can ask about many times. */
  private frameMeshes: DrawnMesh[] | null = null;
  private usedLabels = 0;

  constructor(private readonly options: PackageViewOptions) {
    const { container } = options;
    this.element.className = 'scene-overlay';
    this.labels.className = 'scene-overlay scene-labels';
    container.append(this.labels, this.element);

    const { signal } = this.abort;
    const capture = { signal, capture: true };
    container.addEventListener('pointerdown', (e) => this.onPointerDown(e), { signal });
    window.addEventListener('pointermove', (e) => this.onPointerMove(e), capture);
    window.addEventListener('pointerup', (e) => this.onPointerUp(e), capture);
    window.addEventListener('pointercancel', () => this.cancel(), capture);
    window.addEventListener('blur', () => this.cancel(), { signal });
    window.addEventListener('keydown', (e) => this.onKeyDown(e), capture);
    // Before the camera, which changes its speed with it.
    window.addEventListener('wheel', (e) => this.onWheel(e), { ...capture, passive: false });
  }

  /** The tool of a package that is active. It has the left mouse button to itself. */
  get tool(): PackageToolHandlers | null {
    return this._tool;
  }

  set tool(tool: PackageToolHandlers | null) {
    if (tool === this._tool) return;
    this.cancel();
    this._tool = tool;
    this.options.canvas.style.cursor = tool?.cursor ?? '';
  }

  /** Draws with every frame. @returns What stops it. */
  addDrawing(draw: (draw: Draw) => void): () => void {
    this.drawings.add(draw);
    return () => this.drawings.delete(draw);
  }

  /** Makes an entity for things that are only there in the editor. */
  createOverlay(name: string): Entity {
    const entity = new Entity(name);
    this.options.app.root.addChild(entity);
    return entity;
  }

  /**
   * Call just before a frame is drawn.
   * @param isShown False while the view does not show the scene, which all of this is about.
   */
  update(isShown = true): void {
    this.frameMeshes = null;
    this.usedLabels = 0;
    const draw = this.draw;
    if (isShown) {
      this._tool?.draw(draw);
      for (const drawing of this.drawings) drawing(draw);
    }
    const labels = this.labels.children;
    for (let i = labels.length - 1; i >= this.usedLabels; i--) labels[i]!.remove();
  }

  hit(x: number, y: number, options: HitOptions = {}): Hit | null {
    const { view, meshes } = this.options;
    const ray = view.ray(x, y);
    const origin = listOf(ray.origin);
    const direction = listOf(ray.direction);
    this.frameMeshes ??= meshes.of(() => true);
    let nearest: { mesh: DrawnMesh; triangle: number; distance: number } | null = null;
    for (const mesh of this.frameMeshes) {
      if (!mesh.bounds.intersectsRay(ray) && !mesh.bounds.containsPoint(ray.origin)) continue;
      if (!(options.filter?.(mesh.object.id) ?? true)) continue;
      const [first] = rayMesh(origin, direction, mesh.positions, mesh.indices);
      if (first && (!nearest || first.distance < nearest.distance)) nearest = { mesh, ...first };
    }
    if (!nearest) return null;
    const { mesh, triangle, distance } = nearest;
    const point = add(origin, direction, distance);
    return { id: mesh.object.id, point, normal: normalOf(mesh, triangle, direction), distance };
  }

  toScreen(point: Readonly<Vec3>): { x: number; y: number } | null {
    const { x, y, depth } = this.options.view.project(point);
    return depth > this.options.view.near ? { x, y } : null;
  }

  dispose(): void {
    this.abort.abort();
    this.element.remove();
    this.labels.remove();
  }

  // --- The active tool --------------------------------------------------------------------------

  private onPointerDown(e: PointerEvent): void {
    if (!this._tool || e.button !== 0 || e.altKey || e.target !== this.options.canvas) return;
    if (this.pressed !== null) return;
    this.pressed = e.pointerId;
    this._tool.pointerDown(this.pointerOf(e, true));
  }

  private onPointerMove(e: PointerEvent): void {
    const isDown = this.pressed === e.pointerId;
    if (!this._tool || !(isDown || e.target === this.options.canvas)) return;
    this._tool.pointerMove(this.pointerOf(e, isDown));
  }

  private onPointerUp(e: PointerEvent): void {
    if (e.button !== 0 || this.pressed !== e.pointerId) return;
    this.pressed = null;
    this._tool?.pointerUp(this.pointerOf(e, false));
  }

  private cancel(): void {
    if (this.pressed === null) return;
    this.pressed = null;
    this._tool?.cancel();
  }

  private onKeyDown(e: KeyboardEvent): void {
    if (!this._tool || isTyping(e.target) || isMenuOpen() || this.options.isNavigating()) return;
    if (document.querySelector('dialog[open], :popover-open')) return;
    if (e.key === 'Escape') {
      if (this.pressed !== null) this.cancel();
      else this.options.editor.setPackageTool(null);
    } else if (!this._tool.keyDown(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  private onWheel(e: WheelEvent): void {
    const isDown = this.pressed !== null;
    if (!this._tool || !(isDown || e.target === this.options.canvas)) return;
    // Shift turns it sideways on some systems.
    const delta = e.deltaY || e.deltaX;
    const steps = -delta / (e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 3 : 100);
    if (steps === 0 || !this._tool.wheel(steps, this.pointerOf(e, isDown))) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  private pointerOf(e: MouseEvent, isDown: boolean): ToolPointer {
    const { view, canvas } = this.options;
    const { left, top } = canvas.getBoundingClientRect();
    const [x, y] = [e.clientX - left, e.clientY - top];
    const ray = view.ray(x, y);
    const origin = listOf(ray.origin);
    const direction = listOf(ray.direction);
    const onPlane: ToolPointer['onPlane'] = (point, normal) =>
      intersectPlane(origin, direction, point, normal);
    return {
      x,
      y,
      isDown,
      shift: e.shiftKey,
      ctrl: e.ctrlKey || e.metaKey,
      ray: { origin, direction },
      hit: (options) => this.hit(x, y, options),
      onPlane,
      onGround: (height = 0) => onPlane([0, height, 0], [0, 1, 0]),
    };
  }

  // --- Drawing ----------------------------------------------------------------------------------

  private readonly draw: Draw = {
    line: (from, to, color) => this.drawLines([from, to], color),
    path: (points, color, closed = false) => {
      const pairs = points.slice(1).flatMap((point, i) => [points[i]!, point]);
      if (closed && points.length > 2) pairs.push(points.at(-1)!, points[0]!);
      this.drawLines(pairs, color);
    },
    box: (min, max, color) => this.drawLines(boxEdges(min, max), color),
    label: (point, text) => {
      const at = this.toScreen(point);
      if (!at) return;
      const labels = this.labels.children;
      const label = labels[this.usedLabels] ?? this.labels.appendChild(newLabel());
      this.usedLabels++;
      if (label.textContent !== text) label.textContent = text;
      (label as HTMLElement).style.transform = `translate(${at.x}px, ${at.y}px)`;
    },
  };

  private drawLines(points: readonly Readonly<Vec3>[], color: DrawColor | undefined): void {
    if (points.length === 0) return;
    const positions = points.map(([x, y, z]) => new PcVec3(x, y, z));
    this.options.app.drawLines(positions, colorOf(color), false, this.options.layer);
  }
}

function newLabel(): HTMLElement {
  const label = document.createElement('div');
  label.className = 'scene-label';
  return label;
}

/** Where a ray meets a plane. Null if it runs along the plane or away from it. */
export function intersectPlane(
  origin: Readonly<Vec3>,
  direction: Readonly<Vec3>,
  point: Readonly<Vec3>,
  normal: Readonly<Vec3>,
): Vec3 | null {
  const facing = dot(direction, normal);
  if (Math.abs(facing) < 1e-6) return null;
  const distance = (dot(point, normal) - dot(origin, normal)) / facing;
  return distance < 0 ? null : add(origin, direction, distance);
}

/** The two ends of each of the 12 edges of a box. */
export function boxEdges(min: Readonly<Vec3>, max: Readonly<Vec3>): Vec3[] {
  const corner = (i: number): Vec3 => [
    i & 1 ? max[0] : min[0],
    i & 2 ? max[1] : min[1],
    i & 4 ? max[2] : min[2],
  ];
  return [1, 2, 4].flatMap((axis) =>
    [0, 1, 2, 3, 4, 5, 6, 7]
      .filter((i) => !(i & axis))
      .flatMap((i) => [corner(i), corner(i | axis)]),
  );
}

/** The normal of a triangle, on the side that the ray comes from. */
function normalOf(mesh: DrawnMesh, triangle: number, direction: Readonly<Vec3>): Vec3 {
  const [a, b, c] = [0, 1, 2].map((i) => {
    const index = triangle * 3 + i;
    return pointAt(mesh.positions, mesh.indices ? mesh.indices[index]! : index);
  }) as [Vec3, Vec3, Vec3];
  const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const normal: Vec3 = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  const length = Math.hypot(...normal) || 1;
  const sign = dot(normal, direction) > 0 ? -1 : 1;
  return normal.map((n) => (n * sign) / length + 0) as Vec3; // + 0 turns -0 into 0
}

export function colorOf(color: DrawColor | undefined): Color {
  if (color === undefined) return DEFAULT_COLOR;
  if (typeof color !== 'string') return new Color(color[0] ?? 1, color[1] ?? 1, color[2] ?? 1);
  return /^#[\da-f]{6}$/i.test(color) ? new Color().fromString(color) : DEFAULT_COLOR;
}

const dot = (a: Readonly<Vec3>, b: Readonly<Vec3>): number =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

const add = (a: Readonly<Vec3>, b: Readonly<Vec3>, times: number): Vec3 => [
  a[0] + b[0] * times,
  a[1] + b[1] * times,
  a[2] + b[2] * times,
];

const listOf = ({ x, y, z }: PcVec3): Vec3 => [x, y, z];
