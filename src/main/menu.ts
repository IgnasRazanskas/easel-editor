import { Menu, type BrowserWindow, type MenuItem, type MenuItemConstructorOptions } from 'electron';
import { BUILTIN_MESHES } from '../shared/builtin-assets';
import { IpcChannel, type MenuAction, type MenuCommand, type PackageCommand } from '../shared/ipc';
import { OBJECT_ACTION_GROUPS, OBJECT_ACTION_LABELS } from '../shared/object-actions';
import { acceleratorOf, parseShortcut } from '../shared/shortcuts';
import { placerOf } from './window-place';

/** The item that opens the list of all actions, which does not list itself. */
const FIND_ACTION = 'view.find-action';

/** Items of Electron itself, such as Zoom In, write it out. */
const CMD_OR_CTRL = /CmdOrCtrl|CommandOrControl/;

export interface MenuActions {
  /** The editor window, which handles the commands for scenes. */
  getWindow: () => BrowserWindow | null;
  /** Opens the New Project screen in the window that is open. */
  newProject: () => void;
  openProject: () => void;
  /** Goes back to the launcher. */
  showProjects: () => void;
  /** Opens the Settings window. */
  openSettings: () => void;
}

/** @param packageCommands What the packages of the open project add. */
export function buildMenu(
  actions: MenuActions,
  packageCommands: readonly PackageCommand[] = [],
): Menu {
  const send = (command: MenuCommand) => () => {
    actions.getWindow()?.webContents.send(IpcChannel.MenuCommand, command);
  };
  const isMac = process.platform === 'darwin';
  const runCommand = (id: string): (() => void) => send({ kind: 'package-command', id });

  const template: MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' as const }] : []),
    {
      label: 'File',
      submenu: [
        {
          id: 'file.new',
          label: 'New Scene',
          accelerator: 'CmdOrCtrl+N',
          click: send({ kind: 'new-scene' }),
        },
        {
          id: 'file.open',
          label: 'Open Scene…',
          accelerator: 'CmdOrCtrl+O',
          click: send({ kind: 'open-scene' }),
        },
        { type: 'separator' },
        {
          id: 'file.save',
          label: 'Save',
          accelerator: 'CmdOrCtrl+S',
          click: send({ kind: 'save-scene' }),
        },
        {
          id: 'file.save-as',
          label: 'Save As…',
          accelerator: 'CmdOrCtrl+Shift+S',
          click: send({ kind: 'save-scene-as' }),
        },
        { type: 'separator' },
        { id: 'file.new-project', label: 'New Project…', click: actions.newProject },
        { id: 'file.open-project', label: 'Open Project…', click: actions.openProject },
        { id: 'file.projects', label: 'All Projects…', click: actions.showProjects },
        { id: 'file.packages', label: 'Package Manager…', click: send({ kind: 'packages' }) },
        ...packageItems(packageCommands, 'file', runCommand, isMac),
        { type: 'separator' },
        {
          id: 'file.game-settings',
          label: 'Game Settings…',
          click: send({ kind: 'game-settings' }),
        },
        {
          id: 'file.scene-settings',
          label: 'Scene Settings…',
          click: send({ kind: 'scene-settings' }),
        },
        {
          id: 'file.build',
          label: 'Build Game…',
          accelerator: 'CmdOrCtrl+Shift+B',
          click: send({ kind: 'build' }),
        },
        { type: 'separator' },
        {
          id: 'file.settings',
          label: 'Settings…',
          accelerator: 'CmdOrCtrl+,',
          click: actions.openSettings,
        },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        // Undo and redo are handled in the editor so text fields keep their own undo.
        {
          label: 'Undo',
          accelerator: 'CmdOrCtrl+Z',
          registerAccelerator: false,
          click: send({ kind: 'undo' }),
        },
        {
          label: 'Redo',
          accelerator: process.platform === 'darwin' ? 'Cmd+Shift+Z' : 'Ctrl+Y',
          registerAccelerator: false,
          click: send({ kind: 'redo' }),
        },
        { type: 'separator' },
        // These act on objects, Project files, or focused text. On Windows and Linux the editor
        // handles the keys, so text fields keep their native editing. On macOS the menu takes
        // the keys and the editor edits the field's text.
        {
          label: 'Cut',
          accelerator: 'CmdOrCtrl+X',
          registerAccelerator: isMac,
          click: send({ kind: 'cut' }),
        },
        {
          label: 'Copy',
          accelerator: 'CmdOrCtrl+C',
          registerAccelerator: isMac,
          click: send({ kind: 'copy' }),
        },
        {
          label: 'Paste',
          accelerator: 'CmdOrCtrl+V',
          registerAccelerator: isMac,
          click: send({ kind: 'paste' }),
        },
        { type: 'separator' },
        // Selects the objects or entries of the panel that has the focus, not the interface.
        {
          label: 'Select All',
          accelerator: 'CmdOrCtrl+A',
          registerAccelerator: isMac,
          click: send({ kind: 'select-all' }),
        },
        { type: 'separator' },
        // These keys are handled in the editor so they do not fire while typing in a field.
        {
          label: 'Duplicate',
          accelerator: 'CmdOrCtrl+D',
          registerAccelerator: false,
          click: send({ kind: 'duplicate' }),
        },
        {
          label: 'Delete',
          accelerator: 'Delete',
          registerAccelerator: false,
          click: send({ kind: 'delete' }),
        },
        { type: 'separator' },
        {
          label: 'Toggle Global Space',
          accelerator: 'X',
          registerAccelerator: false,
          click: send({ kind: 'toggle-space' }),
        },
        {
          label: 'Frame Selected',
          accelerator: 'F',
          registerAccelerator: false,
          click: send({ kind: 'frame-selected' }),
        },
        { type: 'separator' },
        {
          id: 'edit.play',
          label: 'Play in New Window',
          accelerator: 'CmdOrCtrl+P',
          click: send({ kind: 'play' }),
        },
        {
          id: 'edit.play-in-editor',
          label: 'Play in Editor',
          accelerator: 'CmdOrCtrl+Shift+P',
          click: send({ kind: 'play-in-editor' }),
        },
      ],
    },
    {
      label: 'GameObject',
      submenu: [
        {
          label: 'Create Empty',
          accelerator: 'CmdOrCtrl+Shift+N',
          click: send({ kind: 'create-empty' }),
        },
        {
          label: '3D Object',
          submenu: BUILTIN_MESHES.map((mesh) => ({
            label: mesh.name,
            click: send({ kind: 'create-primitive', mesh: mesh.ref }),
          })),
        },
        { type: 'separator' },
        {
          label: 'Transform',
          submenu: OBJECT_ACTION_GROUPS.flatMap((group, i): MenuItemConstructorOptions[] => [
            ...(i > 0 ? [{ type: 'separator' as const }] : []),
            ...group.map((action) => ({
              label: OBJECT_ACTION_LABELS[action],
              click: send({ kind: 'object-action', action }),
            })),
          ]),
        },
      ],
    },
    {
      label: 'View',
      submenu: [
        {
          id: FIND_ACTION,
          label: 'Find Action…',
          accelerator: 'CmdOrCtrl+T',
          click: send({ kind: 'find-action' }),
        },
        { type: 'separator' },
        {
          id: 'view.reload',
          label: 'Reload',
          accelerator: 'CmdOrCtrl+R',
          click: (_item, focused) => {
            const win = focused ?? actions.getWindow();
            if (!win) return;
            // Also a way out if the window is somewhere it cannot be used.
            placerOf(win)?.reset();
            if ('webContents' in win) win.webContents.reload();
          },
        },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        { type: 'separator' },
        {
          id: 'view.version-control',
          label: 'Version Control',
          accelerator: 'CmdOrCtrl+Shift+G',
          click: send({ kind: 'version-control' }),
        },
        {
          id: 'view.claude',
          label: 'AI Code',
          accelerator: 'CmdOrCtrl+Shift+L',
          click: send({ kind: 'claude' }),
        },
        {
          id: 'view.console',
          label: 'Console',
          accelerator: 'CmdOrCtrl+Shift+C',
          click: send({ kind: 'console' }),
        },
        { id: 'view.reset-layout', label: 'Reset Layout', click: send({ kind: 'reset-layout' }) },
      ],
    },
    ...packagesMenu(packageCommands, runCommand, isMac),
  ];

  return Menu.buildFromTemplate(template);
}

/** The items for the commands of packages in one of the menus. */
export function packageItems(
  commands: readonly PackageCommand[],
  menu: PackageCommand['menu'],
  run: (id: string) => () => void,
  isMac: boolean,
): MenuItemConstructorOptions[] {
  return commands
    .filter((command) => command.menu === menu)
    .map(({ id, title, shortcut }) => ({
      id: `package:${id}`,
      label: literal(title),
      // The editor handles the keys, so that they do not fire while typing in a field. On macOS the
      // menu would take them anyway.
      ...(shortcut && !isMac
        ? { accelerator: acceleratorOf(parseShortcut(shortcut)), registerAccelerator: false }
        : {}),
      click: run(id),
    }));
}

/** A menu with one for each package in it. There is none without commands for it. */
export function packagesMenu(
  commands: readonly PackageCommand[],
  run: (id: string) => () => void,
  isMac: boolean,
): MenuItemConstructorOptions[] {
  const shown = commands.filter(({ menu }) => menu === 'packages');
  if (shown.length === 0) return [];
  const groups = [...new Set(shown.map(({ group }) => group))];
  return [
    {
      label: 'Packages',
      submenu: groups.map((group) => {
        const own = shown.filter((command) => command.group === group);
        return { label: literal(group), submenu: packageItems(own, 'packages', run, isMac) };
      }),
    },
  ];
}

/** What the list of actions needs of a menu item. */
export type ListedItem = Pick<
  MenuItem,
  'id' | 'label' | 'type' | 'role' | 'visible' | 'accelerator'
> & { submenu?: { items: ListedItem[] } };

/** The items that do something, with their labels after those of the menus they are in. */
function listItems(
  items: readonly ListedItem[],
  menus: readonly string[] = [],
): { item: ListedItem; labels: string[] }[] {
  return items.flatMap((item) => {
    // The menu with the name of the app on macOS is run by the system, not by a click.
    if (!item.visible || item.type === 'separator' || item.role?.toLowerCase() === 'appmenu') {
      return [];
    }
    const labels = [...menus, item.label];
    if (item.submenu) return listItems(item.submenu.items, labels);
    return item.id === FIND_ACTION ? [] : [{ item, labels }];
  });
}

/** Stays the same when the menu is built again, such as for the commands of packages. */
const idOf = (labels: readonly string[]): string => labels.join('\n');

/** Everything that can be chosen in a menu, for the list of all actions. */
export function menuActions(items: readonly ListedItem[], isMac: boolean): MenuAction[] {
  return listItems(items).map(({ item, labels }) => {
    const names = labels.map((label) => label.replaceAll('&&', '&'));
    return {
      id: idOf(labels),
      label: names.at(-1)!,
      path: names.slice(0, -1),
      shortcut: (item.accelerator ?? '').replace(CMD_OR_CTRL, isMac ? 'Cmd' : 'Ctrl'),
    };
  });
}

/** Does what a click on an item of {@link menuActions} does. Nothing if it is gone. */
export function runMenuAction(items: readonly MenuItem[], id: string, win: BrowserWindow): void {
  const item = listItems(items).find(({ labels }) => idOf(labels) === id)?.item;
  // Reload and the like act on the window and its page, which a real click names too.
  (item as MenuItem | undefined)?.click({}, win, win.webContents);
}

/** Keeps `&` from marking a letter in the label of a menu. */
function literal(label: string): string {
  return label.replaceAll('&', '&&');
}
