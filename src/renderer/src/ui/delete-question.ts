import {
  ASSET_USER_KINDS,
  type AssetUser,
  type AssetUserKind,
  type DeleteQuestion,
} from '../../../shared/asset-uses';
import { toAssetPath } from '../../../shared/project';
import { h } from './dom';
import { button, closeButton } from './settings-dialog';

const HEADINGS: Record<AssetUserKind, string> = {
  scene: 'Scenes',
  prefab: 'Prefabs',
  material: 'Materials',
  'animation graph': 'Animation graphs',
  sprite: 'Sprites',
  script: 'Scripts and code',
  'game settings': 'Game settings',
  other: 'Other files',
};

/** How many of the deleted files are named for a file that uses several. */
const MAX_NAMED = 3;

/**
 * Asks whether to delete files and folders of the project, and lists what uses them. A long list
 * scrolls. Resolves to true to delete them.
 * @param paths Like those of assets.
 */
export function askToDelete(
  paths: readonly string[],
  { fileCount, trash, users }: DeleteQuestion,
): Promise<boolean> {
  const what = paths.length === 1 ? `"${nameOf(paths[0]!)}"` : `these ${paths.length} items`;
  const title = `Delete ${what}?`;
  const files = fileCount === 1 ? '1 file' : `${fileCount} files`;
  return new Promise((resolve) => {
    const agree = button(`Move to ${trash}`, () => dialog.close('yes'));
    agree.className = 'primary';
    // The first of its classes also keeps shortcuts of the editor from running behind it.
    const dialog = h(
      'dialog',
      { class: 'game-settings package-question delete-question', attrs: { 'aria-label': title } },
      h('h2', { text: title }),
      h('p', {
        text: `This moves ${files} to the ${trash}. Undo in the editor does not bring them back.`,
      }),
      ...describeUsers(users, paths.length === 1 ? 'it' : 'them', fileCount),
      h(
        'footer',
        {},
        button('Cancel', () => dialog.close()),
        agree,
      ),
      closeButton(() => dialog.close()),
    );
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(dialog.returnValue === 'yes');
    });
    document.body.append(dialog);
    dialog.showModal();
    agree.focus();
  });
}

function describeUsers(users: AssetUser[] | null, them: string, fileCount: number): HTMLElement[] {
  if (users === null) {
    return [h('p', { text: `Easel could not search the project for what uses ${them}.` })];
  }
  if (users.length === 0) return [h('p', { text: `Nothing in the project uses ${them}.` })];
  const count = users.length === 1 ? '1 file' : `${users.length} files`;
  const groups = ASSET_USER_KINDS.flatMap((kind) => {
    const ofKind = users.filter((user) => user.kind === kind);
    if (ofKind.length === 0) return [];
    // Which of them is used says nothing if there is only one.
    const rows = ofKind.map((user) =>
      h(
        'li',
        {},
        h('span', {
          text: user.path === null ? 'The open scene, not saved yet' : shown(user.path),
        }),
        fileCount > 1 && h('small', { text: `uses ${namesOf(user.uses)}` }),
      ),
    );
    return [h('h3', { text: `${HEADINGS[kind]} (${ofKind.length})` }), h('ul', {}, ...rows)];
  });
  return [
    h('p', { text: `Used in ${count}:` }),
    h(
      'div',
      { class: 'delete-users', attrs: { tabindex: '0', role: 'group', 'aria-label': 'Used in' } },
      ...groups,
    ),
  ];
}

/** A path relative to the project, as the Project panel shows it. */
function shown(path: string): string {
  return toAssetPath(path)?.replace(/^\.\.\/src\//, '') ?? path;
}

function nameOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

function namesOf(paths: readonly string[]): string {
  const named = paths.slice(0, MAX_NAMED).map(nameOf).join(', ');
  return paths.length > MAX_NAMED ? `${named} and ${paths.length - MAX_NAMED} more` : named;
}
