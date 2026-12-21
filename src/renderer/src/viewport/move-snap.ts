import { Vec3 as PcVec3, type BoundingBox, type Ray } from 'playcanvas';
import type { GameObject } from '../core/game-object';
import type { Vec3 } from '../core/math';
import type { SnapBase, SnapMode, SnapSettings } from '../core/snapping';
import { pointAt, type DrawnMesh, type DrawnMeshes } from './drawn-meshes';
import type { SceneSync } from './scene-sync';
import {
  add,
  boundsOf,
  closestPoint,
  constrain,
  gridOffset,
  middle,
  nearestOnEdge,
  normalTowards,
  perpendicularTo,
  type Constraint,
} from './snap-math';
import { dot, rayMesh, sub, type RayHit } from './vertex-snap';
import type { ViewProjection } from './view-projection';

/** What snapping moves needs of the scene view. */
export interface MoveSnapHost {
  readonly sync: SceneSync;
  readonly meshes: DrawnMeshes;
  readonly view: ViewProjection;
  /** Where the marker is drawn, over the canvas. */
  readonly container: HTMLElement;
  /** Draws a line of the world over the scene, for one frame. */
  drawLine(from: Readonly<Vec3>, to: Readonly<Vec3>): void;
}

/** What a drag of the Move gizmo moves. */
export interface MovedObjects {
  /** Everything that moves, with its children. Nothing of it is snapped to. */
  moving: readonly GameObject[];
  /**
   * The objects that move just as far as the gizmo does, so their points can be put onto a
   * target. In Local space each object goes its own way, and that is only the active one.
   */
  together: readonly GameObject[];
  active: GameObject;
}

interface Drag extends MovedObjects {
  /** The world positions of the objects that move together, before the drag. */
  starts: Vec3[];
  activeStart: Vec3;
  /** The points that can be put onto a target, where they were before the drag. */
  bases: Map<SnapBase, ArrayLike<number>>;
  /** What can be snapped to. It stays where it is during the drag, so it is read once. */
  targets: DrawnMesh[] | null;
}

/** What a move snapped to. */
interface Snapped {
  mode: SnapMode;
  /** The point of the selection that is put on the target, where it was before the drag. */
  base: Vec3;
  target: Vec3;
  /** The edge the target is on, in the modes that look for one. */
  edge: readonly [Vec3, Vec3] | null;
}

/** The surface under the pointer. */
interface Surface {
  mesh: DrawnMesh;
  hit: RayHit;
  point: Vec3;
  /** Towards the camera. */
  normal: Vec3;
}

/** A place that is close enough to the pointer to snap to it. */
interface Candidate {
  position: Vec3;
  pixels: number;
  depth: number;
  edge: readonly [Vec3, Vec3] | null;
}

/** How far apart two depths can be and still be the same, as a part of how far away they are. */
const DEPTH_TOLERANCE = 1e-4;

/**
 * Snaps the drags of the Move gizmo to the world grid and to the meshes of other objects, in every
 * {@link SnapMode} but `increment`, whose steps PlayCanvas makes itself. What is under or near the
 * pointer is the target; a point of the selection, which the {@link SnapBase} chooses, goes there
 * as far as the dragged handle allows. Without a target the selection follows the pointer.
 */
export class MoveSnap {
  private readonly marker = document.createElement('div');
  private drag: Drag | null = null;
  private snapped: Snapped | null = null;

  constructor(private readonly host: MoveSnapHost) {
    this.marker.className = 'snap-target';
    this.marker.hidden = true;
    host.container.appendChild(this.marker);
  }

  /** Call when a drag starts, before anything has moved. */
  start(objects: MovedObjects): void {
    this.snapped = null;
    this.drag = {
      ...objects,
      starts: objects.together.map((object) => this.positionOf(object)),
      activeStart: this.positionOf(objects.active),
      bases: new Map(),
      targets: null,
    };
  }

  /**
   * Where the drag moves the selection instead of by `offset`. Both are in world space, from where
   * it was before the drag.
   * @param x Where the pointer is in the view, in CSS pixels.
   */
  snap(
    settings: Readonly<SnapSettings>,
    offset: Readonly<Vec3>,
    constraint: Constraint,
    x: number,
    y: number,
  ): Vec3 {
    this.snapped = null;
    if (!this.drag) return [...offset];
    if (settings.mode === 'grid') {
      const bases = this.basesOf(this.drag, settings.base);
      return gridOffset(offset, constraint, boundsOf(bases), settings.grid);
    }
    this.snapped = this.find(this.drag, settings, x, y);
    if (!this.snapped) return [...offset];
    return constrain(sub(this.snapped.target, this.snapped.base), constraint);
  }

  /** Takes the marker away while the drag goes on without snapping. */
  release(): void {
    this.snapped = null;
  }

  end(): void {
    this.drag = null;
    this.snapped = null;
  }

  /** Shows what the drag snapped to where that is seen now. Call before each frame is drawn. */
  update(): void {
    const { snapped, marker, host } = this;
    const point = snapped && host.view.project(snapped.target);
    marker.hidden = !point || point.depth <= 0;
    if (!snapped || !point) return;
    marker.dataset['mode'] = snapped.mode;
    marker.style.transform = `translate(${point.x}px, ${point.y}px)`;
    if (snapped.edge) host.drawLine(...snapped.edge);
  }

  dispose(): void {
    this.end();
    this.marker.remove();
  }

  // --- The point of the selection ---------------------------------------------------------

  /** The points of which one goes onto the target, three numbers for each. */
  private basesOf(drag: Drag, base: SnapBase): ArrayLike<number> {
    let points = drag.bases.get(base);
    if (!points) {
      points = this.findBases(drag, base);
      drag.bases.set(base, points);
    }
    return points;
  }

  private findBases(drag: Drag, base: SnapBase): ArrayLike<number> {
    switch (base) {
      case 'active':
        return drag.activeStart;
      case 'median': {
        const sum = drag.starts.reduce((total, start) => add(total, start), [0, 0, 0]);
        return add([0, 0, 0], sum, 1 / drag.starts.length);
      }
      case 'center':
        return middle(...boundsOf(this.basesOf(drag, 'closest')));
      case 'closest':
        return this.pointsOf(drag);
    }
  }

  /**
   * The vertices of the objects that move together and of their children, and the corners of the
   * bounds of what has none that can be read: sprites, and meshes that follow bones. Without any,
   * the positions of the objects.
   */
  private pointsOf(drag: Drag): ArrayLike<number> {
    const isMoved = (object: GameObject): boolean => drag.together.some((o) => o.contains(object));
    const lists: ArrayLike<number>[] = this.host.meshes.of(isMoved).map((mesh) => mesh.vertices);
    for (const object of drag.together.flatMap((o) => [...o.walk()])) {
      const entity = this.host.sync.entityFor(object);
      if (!entity || !object.enabledInHierarchy) continue;
      if (entity.sprite?.enabled && entity.sprite.aabb) lists.push(cornersOf(entity.sprite.aabb));
      if (!entity.render?.enabled) continue;
      for (const instance of entity.render.meshInstances) {
        if (instance.skinInstance) lists.push(cornersOf(instance.aabb));
      }
    }
    const count = lists.reduce((sum, list) => sum + list.length, 0);
    if (count === 0) return drag.starts.flat();
    // Snapping can start in the middle of a drag, when the objects have moved already.
    const moved = sub(this.positionOf(drag.active), drag.activeStart);
    const points = new Float64Array(count);
    let at = 0;
    for (const list of lists) {
      for (let i = 0; i < list.length; i++) points[at++] = list[i]! - moved[i % 3]!;
    }
    return points;
  }

  private positionOf(object: GameObject): Vec3 {
    const position = this.host.sync.entityFor(object)?.getPosition() ?? PcVec3.ZERO;
    return [position.x, position.y, position.z];
  }

  // --- The target --------------------------------------------------------------------------

  private find(
    drag: Drag,
    { mode, base, distance }: Readonly<SnapSettings>,
    x: number,
    y: number,
  ): Snapped | null {
    const { meshes, view } = this.host;
    const targets = (drag.targets ??= meshes.of((o) => !drag.moving.some((m) => m.contains(o))));
    const bases = this.basesOf(drag, base);
    const onto = (target: Vec3, edge: Candidate['edge'] = null): Snapped => {
      return { mode, base: closestPoint(bases, target), target, edge };
    };

    const ray = view.ray(x, y);
    const surface = surfaceUnder(targets, ray);
    if (mode === 'face') return surface && onto(surface.point);
    if (mode === 'face-center') {
      return surface && onto(surface.mesh.faceCenter(surface.hit.triangle));
    }
    if (mode === 'volume') return surface && onto(middleOfVolume(targets, surface, ray));

    const near = targets.filter((mesh) => view.isNear(mesh.bounds, x, y, distance));
    const candidates = (
      mode === 'vertex'
        ? this.verticesNear(near, x, y, distance)
        : this.edgesNear(near, x, y, distance)
    )
      .filter(({ position }) => !surface || !isBehind(surface, position))
      // Where two are seen at the same place, the one in front.
      .sort((a, b) => Math.round(a.pixels) - Math.round(b.pixels) || a.depth - b.depth);
    if (mode === 'edge-perpendicular') {
      for (const { edge } of candidates) {
        const across = edge && perpendicularTo(bases, ...edge);
        if (across) return { mode, base: across.from, target: across.foot, edge };
      }
      return null;
    }
    const [nearest] = candidates;
    if (!nearest) return null;
    const { position, edge } = nearest;
    return onto(mode === 'edge-center' && edge ? middle(...edge) : position, edge);
  }

  /** The vertices within `distance` pixels of (x, y). */
  private verticesNear(
    meshes: readonly DrawnMesh[],
    x: number,
    y: number,
    distance: number,
  ): Candidate[] {
    const { view } = this.host;
    return meshes.flatMap(({ vertices }) =>
      listOf(vertices.length / 3, (i) => {
        const position = pointAt(vertices, i);
        const point = view.project(position);
        const pixels = Math.hypot(point.x - x, point.y - y);
        if (point.depth <= view.near || pixels > distance) return null;
        return { position, pixels, depth: point.depth, edge: null };
      }),
    );
  }

  /** The nearest points of the edges that come within `distance` pixels of (x, y). */
  private edgesNear(
    meshes: readonly DrawnMesh[],
    x: number,
    y: number,
    distance: number,
  ): Candidate[] {
    const { view } = this.host;
    return meshes.flatMap(({ edges }) =>
      listOf(edges.length / 6, (i) => {
        const edge = [pointAt(edges, i * 2), pointAt(edges, i * 2 + 1)] as const;
        const nearest = nearestOnEdge(view, ...edge, x, y);
        return nearest && nearest.pixels <= distance ? { ...nearest, edge } : null;
      }),
    );
  }
}

/** Makes a list of the results that are not null. */
function listOf<T>(count: number, make: (index: number) => T | null): T[] {
  const list: T[] = [];
  for (let i = 0; i < count; i++) {
    const item = make(i);
    if (item !== null) list.push(item);
  }
  return list;
}

/** Where a ray first meets one of the meshes. */
function surfaceUnder(meshes: readonly DrawnMesh[], ray: Ray): Surface | null {
  const { origin, direction } = vectorsOf(ray);
  let nearest: { mesh: DrawnMesh; hit: RayHit } | null = null;
  for (const mesh of meshes) {
    if (!mesh.bounds.intersectsRay(ray)) continue;
    const [hit] = rayMesh(origin, direction, mesh.positions, mesh.indices);
    if (hit && (!nearest || hit.distance < nearest.hit.distance)) nearest = { mesh, hit };
  }
  if (!nearest) return null;
  const { mesh, hit } = nearest;
  const corner = (i: number): Vec3 => {
    const index = hit.triangle * 3 + i;
    return pointAt(mesh.positions, mesh.indices ? mesh.indices[index]! : index);
  };
  const normal = normalTowards(direction, corner(0), corner(1), corner(2));
  return { mesh, hit, point: add(origin, direction, hit.distance), normal };
}

/** Whether a surface hides a point: it is on the other side of the plane under the pointer. */
function isBehind({ hit, point, normal }: Surface, position: Readonly<Vec3>): boolean {
  return dot(sub(position, point), normal) < -hit.distance * DEPTH_TOLERANCE;
}

/**
 * Halfway through the object under the pointer: between where the ray goes into it and where it
 * comes out first. On a mesh without a back, such as a plane, that is the surface.
 */
function middleOfVolume(meshes: readonly DrawnMesh[], surface: Surface, ray: Ray): Vec3 {
  const { origin, direction } = vectorsOf(ray);
  const { distance } = surface.hit;
  // An object with several materials has a mesh for each, which close it together.
  const exits = meshes
    .filter(({ object, bounds }) => object === surface.mesh.object && bounds.intersectsRay(ray))
    .flatMap((mesh) => rayMesh(origin, direction, mesh.positions, mesh.indices))
    .map((hit) => hit.distance)
    .filter((exit) => exit > distance * (1 + DEPTH_TOLERANCE));
  const exit = exits.length > 0 ? Math.min(...exits) : distance;
  return add(origin, direction, (distance + exit) / 2);
}

function vectorsOf({ origin: o, direction: d }: Ray): { origin: Vec3; direction: Vec3 } {
  return { origin: [o.x, o.y, o.z], direction: [d.x, d.y, d.z] };
}

function cornersOf({ center: c, halfExtents: h }: BoundingBox): number[] {
  return listOf(8, (i) => [
    c.x + (i & 1 ? h.x : -h.x),
    c.y + (i & 2 ? h.y : -h.y),
    c.z + (i & 4 ? h.z : -h.z),
  ]).flat();
}
