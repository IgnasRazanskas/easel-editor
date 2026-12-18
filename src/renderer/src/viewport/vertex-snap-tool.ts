import {
  Ray,
  Vec3 as PcVec3,
  type BoundingBox,
  type CameraComponent,
  type Entity,
  type Mesh,
} from 'playcanvas';
import type { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import type { Vec3 } from '../core/math';
import { isTyping } from '../ui/dom';
import type { SceneSync } from './scene-sync';
import {
  distinctVertices,
  MAX_VERTEX_MARKERS,
  nearestOnScreen,
  rayMesh,
  transformPositions,
  VERTEX_MARKER_RADIUS,
  VERTEX_PICK_RADIUS,
  type ScreenPoint,
} from './vertex-snap';

/** What the vertex snap tool needs of the scene view. */
export interface VertexSnapHost {
  readonly editor: Editor;
  readonly sync: SceneSync;
  readonly camera: CameraComponent;
  readonly canvas: HTMLCanvasElement;
  /** Where the markers are drawn, over the canvas. */
  readonly container: HTMLElement;
  /** Copies the transforms of the moved objects' entities into the objects. */
  writeBack(objects: readonly GameObject[]): void;
  /** The step moves snap to while no vertex is under the pointer, or null if they do not snap. */
  moveStep(): number | null;
}

/** A vertex of a mesh that is drawn. */
interface Vertex {
  object: GameObject;
  /** In world space. */
  position: Vec3;
}

interface Drag {
  pointerId: number;
  objects: GameObject[];
  entities: Entity[];
  /** World positions of the entities when the drag started. */
  starts: PcVec3[];
  /** The vertex that was taken, where it was at the start. */
  source: Vec3;
  /** Where that vertex is now. */
  current: Vec3;
  /** The vertex it snapped to, or null while it moves freely. */
  target: Vec3 | null;
}

/** What one mesh brings: its positions in its own space, and its triangles. */
interface MeshData {
  positions: number[];
  indices: number[] | null;
}

/** A mesh as it is drawn now. */
interface DrawnMesh {
  object: GameObject;
  /** In world space. */
  bounds: BoundingBox;
  /** In world space, three numbers for each vertex. */
  positions: Float32Array;
  indices: number[] | null;
}

/**
 * Vertex snapping, like Unity's: hold `V` and the vertices of the selected mesh under the pointer
 * get white squares, the nearest one larger. Dragging from there moves the object so that vertex lands
 * exactly on the vertex of another mesh nearest the pointer.
 */
export class VertexSnapTool {
  private readonly layer: HTMLElement;
  private readonly abort = new AbortController();
  private readonly meshData = new WeakMap<Mesh, MeshData>();
  private held = false;
  /** Where the pointer is over the view, in CSS pixels, or null when it is elsewhere. */
  private pointer: { x: number; y: number } | null = null;
  /** The vertex a drag would take, and the vertices around it to mark. */
  private hover: { vertex: Vertex; nearby: Vec3[] } | null = null;
  private drag: Drag | null = null;
  private readonly world = new PcVec3();
  private readonly screen = new PcVec3();

  constructor(private readonly host: VertexSnapHost) {
    this.layer = document.createElement('div');
    this.layer.className = 'vertex-markers';
    host.container.appendChild(this.layer);

    // On the window and before anything else, so a drag that starts on a vertex is not taken by a
    // gizmo handle or by selecting.
    const options = { signal: this.abort.signal, capture: true };
    window.addEventListener('keydown', (e) => this.onKeyDown(e), options);
    window.addEventListener('keyup', (e) => this.onKeyUp(e), options);
    window.addEventListener('blur', () => this.release(), options);
    window.addEventListener('pointerdown', (e) => this.onPointerDown(e), options);
    window.addEventListener('pointermove', (e) => this.onPointerMove(e), options);
    window.addEventListener('pointerup', (e) => this.onPointerUp(e), options);
    window.addEventListener('pointercancel', (e) => this.onPointerUp(e), options);
  }

  /** Places the markers where their vertices are seen now. Call before each frame is drawn. */
  update(): void {
    const markers: { position: Vec3; kind: string }[] = [];
    if (this.drag) {
      markers.push({ position: this.drag.current, kind: 'source' });
      if (this.drag.target) markers.push({ position: this.drag.target, kind: 'target' });
    } else if (this.held && this.hover) {
      for (const position of this.hover.nearby) markers.push({ position, kind: '' });
      markers.push({ position: this.hover.vertex.position, kind: 'nearest' });
    }
    if (markers.length === 0 && !this.layer.hasChildNodes()) return;
    const elements: HTMLElement[] = [];
    for (const { position, kind } of markers) {
      const point = this.project(position);
      if (point.depth <= 0) continue;
      const marker = document.createElement('div');
      marker.className = kind ? `vertex-marker ${kind}` : 'vertex-marker';
      marker.style.transform = `translate(${point.x}px, ${point.y}px)`;
      elements.push(marker);
    }
    this.layer.replaceChildren(...elements);
  }

  dispose(): void {
    this.abort.abort();
    this.layer.remove();
  }

  // --- Input -----------------------------------------------------------------------------

  private onKeyDown(e: KeyboardEvent): void {
    if (e.code !== 'KeyV' || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
    if (!this.held) {
      this.held = true;
      this.updateHover();
    }
  }

  private onKeyUp(e: KeyboardEvent): void {
    if (e.code !== 'KeyV') return;
    this.held = false;
    this.hover = null;
  }

  /** The window lost the focus, so keys and buttons may be let go without it hearing. */
  private release(): void {
    this.held = false;
    this.hover = null;
    this.endDrag();
  }

  private onPointerDown(e: PointerEvent): void {
    if (!this.held || this.drag || e.button !== 0 || e.altKey) return;
    if (!(e.target instanceof Node) || !this.host.container.contains(e.target)) return;
    this.pointer = this.localPoint(e);
    this.updateHover();
    const hover = this.hover;
    if (!hover) return;
    e.preventDefault();
    e.stopPropagation();
    this.host.canvas.focus();
    this.startDrag(e.pointerId, hover.vertex);
  }

  private onPointerMove(e: PointerEvent): void {
    const isOver = e.target instanceof Node && this.host.container.contains(e.target);
    this.pointer = isOver || this.drag ? this.localPoint(e) : null;
    if (this.drag) {
      if (e.pointerId === this.drag.pointerId) this.moveDrag();
    } else if (this.held) {
      this.updateHover();
    }
  }

  private onPointerUp(e: PointerEvent): void {
    if (!this.drag || e.pointerId !== this.drag.pointerId) return;
    e.stopPropagation();
    this.endDrag();
    if (this.held) this.updateHover();
  }

  private localPoint(e: PointerEvent): { x: number; y: number } {
    const rect = this.host.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  // --- Dragging --------------------------------------------------------------------------

  /** Moves the selection by a vertex of it; hovering only finds vertices of selected objects. */
  private startDrag(pointerId: number, vertex: Vertex): void {
    const { editor, sync } = this.host;
    editor.history.begin('Vertex Snap');
    const objects = editor.topLevelSelection();
    const entities = objects.flatMap((o) => sync.entityFor(o) ?? []);
    this.hover = null;
    this.drag = {
      pointerId,
      objects,
      entities,
      starts: entities.map((e) => e.getPosition().clone()),
      source: vertex.position,
      current: vertex.position,
      target: null,
    };
  }

  private moveDrag(): void {
    const drag = this.drag;
    const pointer = this.pointer;
    if (!drag || !pointer) return;
    const target = this.findVertex(pointer.x, pointer.y, drag.objects);
    let to: Vec3 | null = target?.position ?? null;
    if (!to) {
      // No vertex under the pointer: the vertex follows it, at the same distance from the camera.
      const free = this.pointOnViewPlane(pointer.x, pointer.y, drag.source);
      const step = this.host.moveStep();
      to = free && step ? snapToSteps(drag.source, free, step) : free;
    }
    if (!to) return;
    const offset = new PcVec3(...to).sub(new PcVec3(...drag.source));
    drag.entities.forEach((entity, i) => {
      const start = drag.starts[i];
      if (start) entity.setPosition(new PcVec3().add2(start, offset));
    });
    drag.current = to;
    drag.target = target?.position ?? null;
    this.host.writeBack(drag.objects);
  }

  private endDrag(): void {
    if (!this.drag) return;
    this.drag = null;
    this.host.editor.history.end();
  }

  // --- Finding vertices ------------------------------------------------------------------

  private updateHover(): void {
    const pointer = this.pointer;
    // Only vertices of the selected objects (and their children) can be taken.
    const selected = this.host.editor.topLevelSelection();
    const vertex =
      pointer && selected.length > 0 ? this.findVertex(pointer.x, pointer.y, [], selected) : null;
    if (!pointer || !vertex) {
      this.hover = null;
      return;
    }
    // Squares on the vertices of that object around the pointer, nearest first.
    const vertices = distinctVertices(
      this.meshesOf([vertex.object]).flatMap(({ positions }) => [...positions]),
    );
    const points = vertices.map((v) => this.project(v));
    const nearby: Vec3[] = [];
    const order = nearestOnScreen(points, pointer.x, pointer.y, VERTEX_MARKER_RADIUS);
    for (const i of order.slice(0, MAX_VERTEX_MARKERS)) {
      const v = vertices[i];
      if (v) nearby.push(v);
    }
    this.hover = { vertex, nearby };
  }

  /**
   * The vertex nearest the pointer, on screen, of the mesh under the pointer; or if there is none,
   * of any mesh with a vertex close enough to the pointer.
   * @param exclude Objects whose meshes, and those of their children, are left out.
   */
  private findVertex(
    x: number,
    y: number,
    exclude: readonly GameObject[],
    only: readonly GameObject[] | null = null,
  ): Vertex | null {
    const candidates: GameObject[] = [];
    for (const [object] of this.host.sync.drawnMeshes()) {
      if (exclude.some((o) => o.contains(object))) continue;
      if (only && !only.some((o) => o.contains(object))) continue;
      candidates.push(object);
    }
    const meshes = this.meshesOf(candidates);

    const ray = this.ray(x, y);
    const origin: Vec3 = [ray.origin.x, ray.origin.y, ray.origin.z];
    const dir: Vec3 = [ray.direction.x, ray.direction.y, ray.direction.z];
    let hit: { object: GameObject; distance: number } | null = null;
    for (const mesh of meshes) {
      if (!mesh.bounds.intersectsRay(ray)) continue;
      const distance = rayMesh(origin, dir, mesh.positions, mesh.indices);
      if (distance !== null && (!hit || distance < hit.distance)) {
        hit = { object: mesh.object, distance };
      }
    }

    const hitObject = hit?.object;
    const pool = hitObject ? meshes.filter((m) => m.object === hitObject) : meshes;
    let best: (Vertex & { distance: number }) | null = null;
    for (const mesh of pool) {
      const { positions } = mesh;
      for (let i = 0; i + 2 < positions.length; i += 3) {
        const position: Vec3 = [positions[i]!, positions[i + 1]!, positions[i + 2]!];
        const point = this.project(position);
        if (point.depth <= 0) continue;
        const distance = Math.hypot(point.x - x, point.y - y);
        if (!hit && distance > VERTEX_PICK_RADIUS) continue;
        if (!best || distance < best.distance) best = { object: mesh.object, position, distance };
      }
    }
    return best && { object: best.object, position: best.position };
  }

  /**
   * The drawn meshes of these objects (not of their children), with world positions. Not those
   * that bones deform: only the graphics card knows where their vertices are.
   */
  private meshesOf(objects: readonly GameObject[]): DrawnMesh[] {
    const wanted = new Set(objects);
    const meshes: DrawnMesh[] = [];
    for (const [object, entity] of this.host.sync.drawnMeshes()) {
      if (!wanted.has(object)) continue;
      for (const instance of entity.render?.meshInstances ?? []) {
        if (instance.skinInstance) continue;
        const data = this.dataOf(instance.mesh);
        if (!data) continue;
        const matrix = instance.node.getWorldTransform().data;
        const positions = transformPositions(data.positions, matrix);
        meshes.push({ object, bounds: instance.aabb, positions, indices: data.indices });
      }
    }
    return meshes;
  }

  /** The positions and triangles of a mesh, read once from what it keeps of its buffers. */
  private dataOf(mesh: Mesh | null): MeshData | null {
    if (!mesh) return null;
    let data = this.meshData.get(mesh);
    if (!data) {
      const positions: number[] = [];
      const indices: number[] = [];
      mesh.getPositions(positions);
      const count = mesh.getIndices(indices);
      data = { positions, indices: count > 0 ? indices : null };
      this.meshData.set(mesh, data);
    }
    return data;
  }

  // --- Camera ----------------------------------------------------------------------------

  /** Where a point of the world is in the view. Runs for every vertex, so it reuses its vectors. */
  private project(position: Readonly<Vec3>): ScreenPoint {
    const camera = this.host.camera;
    const world = this.world.set(position[0], position[1], position[2]);
    const { x, y } = camera.worldToScreen(world, this.screen);
    const depth = world.sub(camera.entity.getPosition()).dot(camera.entity.forward);
    return { x, y, depth };
  }

  /** The ray from the camera through a point of the view. */
  private ray(x: number, y: number): Ray {
    const camera = this.host.camera;
    const near = camera.screenToWorld(x, y, camera.nearClip);
    const far = camera.screenToWorld(x, y, camera.farClip);
    return new Ray(near, new PcVec3().sub2(far, near).normalize());
  }

  /** Where a point of the view is on the plane facing the camera through `through`. */
  private pointOnViewPlane(x: number, y: number, through: Readonly<Vec3>): Vec3 | null {
    const ray = this.ray(x, y);
    const normal = this.host.camera.entity.forward;
    const facing = ray.direction.dot(normal);
    if (Math.abs(facing) < 1e-6) return null;
    const point = new PcVec3(through[0], through[1], through[2]);
    const t = new PcVec3().sub2(point, ray.origin).dot(normal) / facing;
    if (t <= 0) return null;
    const hit = ray.direction.clone().mulScalar(t).add(ray.origin);
    return [hit.x, hit.y, hit.z];
  }
}

/** Where `to` goes when the move from `from` is rounded to whole steps along each world axis. */
function snapToSteps(from: Readonly<Vec3>, to: Readonly<Vec3>, step: number): Vec3 {
  const round = (i: 0 | 1 | 2): number => from[i] + Math.round((to[i] - from[i]) / step) * step;
  return [round(0), round(1), round(2)];
}
