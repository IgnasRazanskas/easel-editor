import { Menu, type BrowserWindow, type MenuItemConstructorOptions } from 'electron';
import { BUILTIN_MESHES } from '../shared/builtin-assets';
import { IpcChannel, type MenuCommand, type PackageCommand } from '../shared/ipc';
import { OBJECT_ACTION_GROUPS, OBJECT_ACTION_LABELS } from '../shared/object-actions';
import { acceleratorOf, parseShortcut } from '../shared/shortcuts';

export interface MenuActions {
  /** The editor window, which handles the commands for scenes. */
  getWindow: () => BrowserWindow | null;
  newProject: () => void;
  openProject: () => void;
  /** Goes back to the launcher. */
  showProjects: () => void;
  /** Adds a multiplayer server to the open project, or updates it. */
  addServer: () => void;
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
        { id: 'file.add-server', label: 'Add Multiplayer Server…', click: actions.addServer },
        { type: 'separator' },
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
        { role: 'reload' },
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
    ...packagesMenu(packageCommands, (id) => send({ kind: 'package-command', id }), isMac),
  ];

  return Menu.buildFromTemplate(template);
}

/** A menu with one for each package in it. There is none without commands. */
export function packagesMenu(
  commands: readonly PackageCommand[],
  run: (id: string) => () => void,
  isMac: boolean,
): MenuItemConstructorOptions[] {
  if (commands.length === 0) return [];
  const entryOf = ({ id, title, shortcut }: PackageCommand): MenuItemConstructorOptions => ({
    id: `package:${id}`,
    label: literal(title),
    // The editor handles the keys, so that they do not fire while typing in a field. On macOS the
    // menu would take them anyway.
    ...(shortcut && !isMac
      ? { accelerator: acceleratorOf(parseShortcut(shortcut)), registerAccelerator: false }
      : {}),
    click: run(id),
  });
  const groups = [...new Set(commands.map(({ group }) => group))];
  return [
    {
      label: 'Packages',
      submenu: groups.map((group) => ({
        label: literal(group),
        submenu: commands.filter((command) => command.group === group).map(entryOf),
      })),
    },
  ];
}

/** Keeps `&` from marking a letter in the label of a menu. */
function literal(label: string): string {
  return label.replaceAll('&', '&&');
}
