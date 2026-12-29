import {
  Gizmo,
  Quat,
  RotateGizmo,
  TranslateGizmo,
  Vec3,
  type CameraComponent,
  type GraphNode,
  type Layer,
} from 'playcanvas';
import type { TransformSpace } from '../core/editor';
import type { Vec3 as CoreVec3 } from '../core/math';
import type { Constraint } from './snap-math';

/** Spaces PlayCanvas does not know: the gizmo is turned by {@link spaceRotation}. */
type OwnSpace = Exclude<TransformSpace, 'world' | 'local'>;

function isOwnSpace(space: TransformSpace | undefined): space is OwnSpace {
  return space === 'normal' || space === 'view' || space === 'parent';
}

/**
 * The world rotation of the gizmo's axes in `space`, for these nodes with the active one last.
 * Global is no rotation; Local and Normal are the active node's rotation; View is the camera's;
 * Parent is that of the active node's parent, or none without one.
 */
export function spaceRotation(
  space: TransformSpace,
  nodes: readonly GraphNode[],
  camera: GraphNode,
  out = new Quat(),
): Quat {
  const active = nodes.at(-1);
  switch (space) {
    case 'world':
      return out.set(0, 0, 0, 1);
    case 'local':
    case 'normal':
      return active ? out.copy(active.getRotation()) : out.set(0, 0, 0, 1);
    case 'view':
      return out.copy(camera.getRotation());
    case 'parent':
      return active?.parent ? out.copy(active.parent.getRotation()) : out.set(0, 0, 0, 1);
  }
}

/**
 * PlayCanvas moves the nodes by an offset, and rotates them about an axis, in the gizmo's axes
 * when it is Local and in the world's when it is Global. In the other spaces the gizmo works as
 * if Global, so all nodes move together around their middle, but its axes are turned; these
 * turn the offset and the axis by the same rotation, from the start of the drag.
 *
 * They replace methods PlayCanvas keeps private, which a test checks are still there.
 */
interface NodeMoves {
  _setNodePositions(delta: Vec3): void;
}
interface NodeRotations {
  _setNodeRotations(axis: string, angleAxis: Vec3, angleDelta: number): void;
}

/**
 * Decides where a move goes that would be by `offset`, from where the drag started, along what the
 * constraint of the dragged handle allows. All in world space.
 */
export type MoveSnapper = (offset: CoreVec3, constraint: Constraint) => CoreVec3;

const rotation = new Quat();
const turned = new Vec3();
const UPDATE_EPSILON = 1e-6;

/**
 * Turns the gizmo's root by {@link spaceRotation} in spaces PlayCanvas does not know. Called on
 * every frame, so View follows the camera. Returns whether it turned.
 */
function updateOwnRotation(gizmo: Gizmo, space: OwnSpace): boolean {
  spaceRotation(space, gizmo.nodes, gizmo.camera.entity, rotation);
  if (rotation.equalsApprox(gizmo.root.getRotation(), UPDATE_EPSILON)) return false;
  gizmo.root.setRotation(rotation);
  gizmo.fire(Gizmo.EVENT_ROTATIONUPDATE, rotation.getEulerAngles());
  return true;
}

/**
 * The Move gizmo, which also knows the Normal, View and Parent spaces, and can snap to more than
 * steps.
 */
export class OrientedTranslateGizmo extends TranslateGizmo {
  /** Snaps moves while {@link snap} is on. Null for steps of {@link snapIncrement}. */
  snapper: MoveSnapper | null = null;
  private space: TransformSpace = 'world';

  constructor(camera: CameraComponent, layer: Layer) {
    super(camera, layer);
    const self = this as unknown as NodeMoves;
    const move = self._setNodePositions.bind(this);
    self._setNodePositions = (delta) => {
      move(isOwnSpace(this.space) ? this._rootStartRot.transformVector(delta, turned) : delta);
    };
  }

  setSpace(space: TransformSpace): void {
    this.space = space;
    this.coordSpace = space === 'local' ? 'local' : 'world';
  }

  protected override _updateRotation(): void {
    // Also called from the constructor of the base class, before `space` is set.
    if (!isOwnSpace(this.space)) return super._updateRotation();
    if (updateOwnRotation(this, this.space)) this._renderUpdate = true;
  }

  /** PlayCanvas calls this with each move of a drag, in the axes the gizmo had at the start. */
  protected override _snapVector(move: Vec3, increment: number): Vec3 {
    if (!this.snap || !this.snapper) return super._snapVector(move, increment);
    const { x, y, z } = this._rootStartRot.transformVector(move, turned);
    turned.set(...this.snapper([x, y, z], this.dragConstraint()));
    return rotation.copy(this._rootStartRot).invert().transformVector(turned, move);
  }

  private dragConstraint(): Constraint {
    const axis = this._selectedAxis;
    if (axis !== 'x' && axis !== 'y' && axis !== 'z') return { kind: 'free' };
    const { x, y, z } = this._rootStartRot.transformVector(
      new Vec3(axis === 'x' ? 1 : 0, axis === 'y' ? 1 : 0, axis === 'z' ? 1 : 0),
    );
    return this._selectedIsPlane
      ? { kind: 'plane', normal: [x, y, z] }
      : { kind: 'line', direction: [x, y, z] };
  }
}

/** The Rotate gizmo, which also knows the Normal, View and Parent spaces. */
export class OrientedRotateGizmo extends RotateGizmo {
  private space: TransformSpace = 'world';

  constructor(camera: CameraComponent, layer: Layer) {
    super(camera, layer);
    const self = this as unknown as NodeRotations;
    const rotate = self._setNodeRotations.bind(this);
    self._setNodeRotations = (axis, angleAxis, angleDelta) => {
      // The camera-facing ring and free rotation already give an axis in world space.
      const isGizmoAxis = axis === 'x' || axis === 'y' || axis === 'z';
      const worldAxis =
        isOwnSpace(this.space) && isGizmoAxis
          ? this._rootStartRot.transformVector(angleAxis, turned)
          : angleAxis;
      rotate(axis, worldAxis, angleDelta);
    };
  }

  setSpace(space: TransformSpace): void {
    this.space = space;
    this.coordSpace = space === 'local' ? 'local' : 'world';
  }

  /** Leaves only the ring around Z, for what is flat and stays so. */
  setFlat(isFlat: boolean): void {
    const { x, y, xyz, f } = this._shapes;
    for (const { entity } of [x, y, xyz, f]) entity.enabled = !isFlat;
  }

  protected override _updateRotation(): void {
    if (!isOwnSpace(this.space)) return super._updateRotation();
    if (updateOwnRotation(this, this.space)) this._renderUpdate = true;
  }
}
