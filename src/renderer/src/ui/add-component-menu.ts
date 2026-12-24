import { SCRIPTS_FOLDER, toProjectPath } from '../../../shared/project';
import type { IconName } from './icons';
import { showSearchMenu } from './search-menu';

/** Something the Add Component menu can add. */
export interface AddItem {
  label: string;
  /** The folders it is in, from the outside in. None for what is at the top. */
  folders: readonly string[];
  kind: 'component' | 'package' | 'script';
  action: () => void;
}

/** Name of the folder of all scripts. */
export const SCRIPTS_MENU_FOLDER = 'Scripts';

/**
 * The folders a script is in. Those in the scripts folder of the project are in the same folders
 * there; others, which the project panel only lists as one, are in none.
 * @param path Of the file, relative to the project.
 */
export function scriptFolders(path: string): string[] {
  const prefix = `${toProjectPath(SCRIPTS_FOLDER)}/`;
  const inside = path.startsWith(prefix) ? path.slice(prefix.length).split('/').slice(0, -1) : [];
  return [SCRIPTS_MENU_FOLDER, ...inside];
}

/**
 * The folder of each built-in component, by its name, and its icon. The icons are those the
 * Hierarchy shows for an object with the component.
 */
const BUILT_INS = new Map<string, { folder: string; icon?: IconName }>([
  ['Anim', { folder: 'Animation' }],
  ['Audio Listener', { folder: 'Audio', icon: 'audioListener' }],
  ['Sound', { folder: 'Audio', icon: 'sound' }],
  ['Network Object', { folder: 'Network' }],
  ['Character Controller', { folder: 'Physics' }],
  ['Collider', { folder: 'Physics' }],
  ['Joint', { folder: 'Physics' }],
  ['Rigidbody', { folder: 'Physics' }],
  ['Camera', { folder: 'Rendering', icon: 'camera' }],
  ['GSplat', { folder: 'Rendering' }],
  ['Sprite', { folder: 'Rendering', icon: 'image' }],
  ['Screen', { folder: 'UI', icon: 'ui' }],
  ['Element', { folder: 'UI', icon: 'ui' }],
  ['Button', { folder: 'UI', icon: 'ui' }],
  ['Layout Group', { folder: 'UI', icon: 'ui' }],
  ['Scroll View', { folder: 'UI', icon: 'ui' }],
  ['Light', { folder: 'Rendering', icon: 'light' }],
  ['Mesh Renderer', { folder: 'Rendering' }],
  ['Particle System', { folder: 'Rendering', icon: 'particles' }],
]);

/** Puts a built-in component that is in no folder into the folder of its group. */
function inGroup(item: AddItem): AddItem {
  const group = item.kind === 'component' ? BUILT_INS.get(item.label)?.folder : undefined;
  return group && item.folders.length === 0 ? { ...item, folders: [group] } : item;
}

function itemIcon({ kind, label }: AddItem): IconName {
  if (kind === 'script') return 'script';
  if (kind === 'package') return 'gameObject';
  return BUILT_INS.get(label)?.icon ?? 'gameObject';
}

/**
 * Shows what can be added to an object, below a point on the screen. It starts with the folder
 * that has the groups of built-in components and the folder for scripts.
 */
export function showAddComponentMenu(x: number, y: number, items: readonly AddItem[]): void {
  const listed = items.map(inGroup).map((item) => ({ ...item, icon: itemIcon(item) }));
  showSearchMenu(x, y, 'Add Component', listed, 'Nothing to add');
}
