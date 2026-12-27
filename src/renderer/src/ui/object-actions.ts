import { Quat, Vec3 as PcVec3 } from 'playcanvas';
import {
  OBJECT_ACTION_GROUPS,
  OBJECT_ACTION_LABELS,
  type ObjectAction,
} from '../../../shared/object-actions';
import { LightComponent } from '../core/components/light';
import type { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import type { Vec3 } from '../core/math';
import { worldPointToLocal, worldPosition } from '../core/world-transform';
import { snapToGrid } from '../viewport/snap-math';
import { isMenuOpen, type MenuEntry } from './context-menu';
import { showRadialMenu } from './radial-menu';

/** What the actions need of the scene view. */
export interface ActionView {
  /** Where the camera is, and how it is turned, in Euler degrees. */
  cameraPose(): { position: Vec3; rotation: Vec3 };
  /** The point in the middle of the view, which the camera orbits. */
  readonly pivot: Vec3;
  /** Puts the camera at `position`, looking along `forward` with `up` at the top. */
  lookFrom(position: Vec3, forward: Vec3, up: Vec3): void;
  /** The lowest height that the object and its children draw at, or null if they draw nothing. */
  lowestPoint(object: GameObject): number | null;
  /** False if it does not know what the objects draw, because the running game draws them. */
  readonly drawsObjects: boolean;
}

const NEEDS_VIEW: ReadonlySet<ObjectAction> = new Set([
  'set-to-view',
  'view-to-object',
  'move-to-view-center',
  'drop-to-ground',
]);

/** The objects an action is about: the active one, or all selected ones without their children. */
function targetsOf(editor: Editor, action: ObjectAction): GameObject[] {
  const active = editor.activeObject;
  if (!active) return [];
  if (action === 'set-to-view' || action === 'view-to-object') return [active];
  const targets = editor.topLevelSelection();
  // Moving what the active object is inside of would move the active object too.
  return action === 'move-to-active' ? targets.filter((o) => !o.contains(active)) : targets;
}

export function canRunObjectAction(
  editor: Editor,
  view: ActionView | null,
  action: ObjectAction,
): boolean {
  if (!view && NEEDS_VIEW.has(action)) return false;
  if (action === 'drop-to-ground' && !view?.drawsObjects) return false;
  return targetsOf(editor, action).length > 0;
}

/** Does an action with the selected objects, as one undo step. */
export function runObjectAction(
  editor: Editor,
  view: ActionView | null,
  action: ObjectAction,
): void {
  if (!canRunObjectAction(editor, view, action)) return;
  const targets = targetsOf(editor, action);
  const active = editor.activeObject!;
  if (action === 'view-to-object') {
    alignView(view!, active);
    return;
  }
  editor.history.transact(OBJECT_ACTION_LABELS[action], () => {
    switch (action) {
      case 'set-to-view':
        setToView(view!, active);
        break;
      case 'move-to-view-center':
        moveTogether(targets, view!.pivot);
        break;
      case 'move-to-origin':
        moveTogether(targets, [0, 0, 0]);
        break;
      case 'move-to-active': {
        const position = worldPosition(active);
        for (const object of targets) moveTo(object, position);
        break;
      }
      case 'snap-to-grid':
        for (const object of targets) {
          moveTo(object, snapToGrid(worldPosition(object), editor.snap.grid));
        }
        break;
      case 'drop-to-ground':
        for (const object of targets) {
          const [x, y, z] = worldPosition(object);
          const lowest = view!.lowestPoint(object);
          moveTo(object, [x, lowest === null ? 0 : y - lowest, z]);
        }
        break;
      case 'reset-transform':
        for (const object of targets) {
          object.transform.set({ position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] });
        }
        break;
    }
  });
}

/** The entries of the Transform submenu of the object menus. */
export function objectActionEntries(editor: Editor, view: ActionView | null): MenuEntry[] {
  return OBJECT_ACTION_GROUPS.flatMap((group, i): MenuEntry[] => [
    ...(i > 0 ? [{ separator: true as const }] : []),
    ...group.map((action) => ({
      label: OBJECT_ACTION_LABELS[action],
      disabled: !canRunObjectAction(editor, view, action),
      action: () => runObjectAction(editor, view, action),
    })),
  ]);
}

/** The actions in the radial menu, clockwise from the top. */
const RADIAL_ACTIONS: readonly ObjectAction[] = [
  'view-to-object',
  'move-to-view-center',
  'set-to-view',
  'move-to-active',
  'drop-to-ground',
  'reset-transform',
  'move-to-origin',
  'snap-to-grid',
];

/**
 * Shows the radial menu of the selected objects around the pointer.
 * @returns False if nothing is selected, so there is no menu to show.
 */
export function showObjectRadialMenu(
  editor: Editor,
  view: ActionView | null,
  x: number,
  y: number,
): boolean {
  const active = editor.activeObject;
  if (!active || document.querySelector('dialog[open]')) return false;
  // Not over another menu, or again while this one is open.
  if (isMenuOpen()) return true;
  const count = editor.selection.length;
  showRadialMenu(
    x,
    y,
    count > 1 ? `${count} objects` : active.name,
    RADIAL_ACTIONS.map((action) => ({
      label: OBJECT_ACTION_LABELS[action],
      disabled: !canRunObjectAction(editor, view, action),
      action: () => runObjectAction(editor, view, action),
    })),
    'KeyS',
  );
  return true;
}

function moveTo(object: GameObject, position: Readonly<Vec3>): void {
  object.transform.setPosition(clean(worldPointToLocal(position, object.parent)));
}

/** Moves objects so that the middle of them is at `target`, keeping how they are arranged. */
function moveTogether(objects: readonly GameObject[], target: Readonly<Vec3>): void {
  const positions = objects.map(worldPosition);
  const middle = (axis: 0 | 1 | 2): number =>
    positions.reduce((sum, p) => sum + p[axis], 0) / positions.length;
  const offset: Vec3 = [target[0] - middle(0), target[1] - middle(1), target[2] - middle(2)];
  objects.forEach((object, i) => {
    const [x, y, z] = positions[i]!;
    moveTo(object, [x + offset[0], y + offset[1], z + offset[2]]);
  });
}

function worldRotation(object: GameObject): Quat {
  const [x, y, z] = object.transform.rotation;
  const local = new Quat().setFromEulerAngles(x, y, z);
  return object.parent ? worldRotation(object.parent).mul(local) : local;
}

/**
 * How an object is turned against a camera that looks the way it does. Directional and spot lights
 * shine down their -Y axis, and a camera looks along its -Z axis.
 */
function aim(object: GameObject): Quat {
  const type = object.getComponent(LightComponent)?.getProperty('lightType');
  const isAimed = type === 'directional' || type === 'spot';
  return new Quat().setFromEulerAngles(isAimed ? 90 : 0, 0, 0);
}

/** Puts the object where the scene view's camera is, looking the same way. Scale stays. */
function setToView(view: ActionView, object: GameObject): void {
  const { position, rotation } = view.cameraPose();
  const world = new Quat().setFromEulerAngles(...rotation).mul(aim(object));
  const local = object.parent ? worldRotation(object.parent).invert().mul(world) : world;
  const angles = local.getEulerAngles();
  object.transform.set({
    position: clean(worldPointToLocal(position, object.parent)),
    rotation: clean([angles.x, angles.y, angles.z]),
  });
}

/** Turns the scene view to see what the object sees. */
function alignView(view: ActionView, object: GameObject): void {
  const camera = worldRotation(object).mul(aim(object).invert());
  const direction = (x: number, y: number, z: number): Vec3 => {
    const v = camera.transformVector(new PcVec3(x, y, z));
    return [v.x, v.y, v.z];
  };
  view.lookFrom(worldPosition(object), direction(0, 0, -1), direction(0, 1, 0));
}

/** Rounds away the float noise of turning and moving, such as -0 and 1.9999999999. */
function clean(v: Vec3): Vec3 {
  return v.map((n) => Math.round(n * 1e6) / 1e6 || 0) as Vec3;
}
