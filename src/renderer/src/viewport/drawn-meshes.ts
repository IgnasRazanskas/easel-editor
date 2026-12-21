import type { BoundingBox, Mesh } from 'playcanvas';
import type { GameObject } from '../core/game-object';
import type { Vec3 } from '../core/math';
import {
  findTopology,
  weldVertices,
  type MeshTopology,
  type WeldedVertices,
} from './mesh-features';
import type { SceneSync } from './scene-sync';
import { transformPositions } from './vertex-snap';

/** What one mesh brings, in its own space. Its parts are found when they are first asked for. */
class MeshShape {
  private _welded: WeldedVertices | undefined;
  private _topology: MeshTopology | undefined;

  constructor(
    readonly positions: number[],
    readonly indices: number[] | null,
  ) {}

  get welded(): WeldedVertices {
    return (this._welded ??= weldVertices(this.positions));
  }

  get topology(): MeshTopology {
    return (this._topology ??= findTopology(this.welded, this.indices));
  }
}

/** A mesh as it is drawn now. Its lists are in world space, three numbers for each point. */
export class DrawnMesh {
  private _positions: Float32Array | undefined;
  private _vertices: Float32Array | undefined;
  private _edges: Float32Array | undefined;
  private _faceCenters: Float32Array | undefined;

  constructor(
    readonly object: GameObject,
    /** In world space. */
    readonly bounds: BoundingBox,
    private readonly shape: MeshShape,
    private readonly matrix: ArrayLike<number>,
  ) {}

  /** Three indices of positions for each triangle, or null if every three positions make one. */
  get indices(): readonly number[] | null {
    return this.shape.indices;
  }

  /** The positions of the triangles, which repeat a corner for each face it is on. */
  get positions(): Float32Array {
    return (this._positions ??= transformPositions(this.shape.positions, this.matrix));
  }

  /** The distinct vertices. */
  get vertices(): Float32Array {
    return (this._vertices ??= transformPositions(this.shape.welded.vertices, this.matrix));
  }

  /** The two ends of each edge, see {@link MeshTopology}. */
  get edges(): Float32Array {
    return (this._edges ??= transformPositions(this.shape.topology.edges, this.matrix));
  }

  /** The middle of the face that a triangle is part of. */
  faceCenter(triangle: number): Vec3 {
    const { faceOf, faceCenters } = this.shape.topology;
    this._faceCenters ??= transformPositions(faceCenters, this.matrix);
    return pointAt(this._faceCenters, faceOf[triangle]!);
  }
}

/** The point at an index of a list with three numbers for each point. */
export function pointAt(points: ArrayLike<number>, index: number): Vec3 {
  return [points[index * 3]!, points[index * 3 + 1]!, points[index * 3 + 2]!];
}

/** Reads the geometry of the meshes in the scene view. */
export class DrawnMeshes {
  private readonly shapes = new WeakMap<Mesh, MeshShape>();

  constructor(private readonly sync: SceneSync) {}

  /**
   * The drawn meshes of the objects that pass (not of their children). Not those that bones
   * deform: only the graphics card knows where their vertices are.
   */
  of(isWanted: (object: GameObject) => boolean): DrawnMesh[] {
    const meshes: DrawnMesh[] = [];
    for (const [object, entity] of this.sync.drawnMeshes()) {
      if (!isWanted(object)) continue;
      for (const instance of entity.render?.meshInstances ?? []) {
        if (instance.skinInstance) continue;
        const shape = this.shapeOf(instance.mesh);
        if (!shape) continue;
        // Copied, as the entity may move while the mesh is still used.
        const matrix = instance.node.getWorldTransform().data.slice();
        meshes.push(new DrawnMesh(object, instance.aabb.clone(), shape, matrix));
      }
    }
    return meshes;
  }

  /** The shape of a mesh, read once from what it keeps of its buffers. */
  private shapeOf(mesh: Mesh | null): MeshShape | null {
    if (!mesh) return null;
    let shape = this.shapes.get(mesh);
    if (!shape) {
      const positions: number[] = [];
      const indices: number[] = [];
      mesh.getPositions(positions);
      const count = mesh.getIndices(indices);
      shape = new MeshShape(positions, count > 0 ? indices : null);
      this.shapes.set(mesh, shape);
    }
    return shape;
  }
}
