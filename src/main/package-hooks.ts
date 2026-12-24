// What packages that extend the editor ask of the main process, for the calls in `editor-api.ts`.
import { ipcMain, shell, type IpcMainInvokeEvent } from 'electron';
import { IpcChannel } from '../shared/ipc';
import { isPackagesInPlay } from '../shared/package-play';
import type { PackageUse } from '../shared/packages';
import { isProgramCommand } from '../shared/programs';
import type { EditorWindow } from './editor-window';
import { requirePackage, type RunningPackage } from './projects/package-permission';
import { resolveInside } from './projects/paths';
import { ProjectFiles } from './projects/project-files';

/** @param requireSender Finds the editor that a message came from, or throws. */
export function registerPackageHooks(
  requireSender: (event: IpcMainInvokeEvent) => EditorWindow,
): void {
  /** Answers messages that start with the name of a package, if it may do that. */
  const handle = <T extends unknown[]>(
    channel: string,
    use: PackageUse,
    answer: (sender: EditorWindow, item: RunningPackage, ...values: T) => unknown,
  ): void => {
    ipcMain.handle(channel, (event, name: unknown, ...values: unknown[]) => {
      if (typeof name !== 'string') throw new TypeError('Expected the name of a package');
      const sender = requireSender(event);
      return answer(sender, requirePackage(sender.session.packages, name, use), ...(values as T));
    });
  };

  registerPrograms(handle);
  registerFiles(handle);
  // The window puts together what all packages show there, which needs no permission.
  ipcMain.handle(IpcChannel.ShowInPlay, (event, state: unknown) => {
    if (!isPackagesInPlay(state)) throw new TypeError('Expected what packages show in games');
    requireSender(event).showInPlay(state);
  });
  ipcMain.handle(IpcChannel.CountPlayWindows, (event) => requireSender(event).playWindows);
}

type Handle = <T extends unknown[]>(
  channel: string,
  use: PackageUse,
  answer: (sender: EditorWindow, item: RunningPackage, ...values: T) => unknown,
) => void;

function text(value: unknown): string {
  if (typeof value !== 'string') throw new TypeError('Expected a text');
  return value;
}

function registerFiles(handle: Handle): void {
  const filesOf = ({ session }: EditorWindow): ProjectFiles =>
    new ProjectFiles(session.project.path);
  /** Changes files while nothing else reads them, and then shows the project as it is. */
  const change = async <T>(sender: EditorWindow, action: () => Promise<T>): Promise<T> => {
    try {
      return await sender.session.inTurn(action);
    } finally {
      sender.reloadSoon();
    }
  };

  handle(IpcChannel.ListProjectFiles, 'files', (sender, _item, folder: unknown) =>
    filesOf(sender).list(text(folder)),
  );
  handle(IpcChannel.ReadProjectFile, 'files', (sender, _item, path: unknown) =>
    filesOf(sender).read(text(path)),
  );
  handle(
    IpcChannel.WriteAnyProjectFile,
    'files',
    (sender, _item, path: unknown, contents: unknown) => {
      const written = contents instanceof Uint8Array ? contents : text(contents);
      return change(sender, () => filesOf(sender).write(text(path), written));
    },
  );
  handle(IpcChannel.RemoveProjectFile, 'files', (sender, _item, path: unknown) =>
    change(sender, () => shell.trashItem(filesOf(sender).locateToRemove(text(path)))),
  );
  handle(
    IpcChannel.InstallProjectFiles,
    'files',
    (sender, { name, folder }, from: unknown, to: unknown) => {
      const source = resolveInside(folder, text(from));
      if (source === null) throw new Error(`${text(from)} is not in the package.`);
      const { settings } = sender.session;
      return change(sender, async () => {
        const known = settings.readInstalled(name);
        try {
          return await filesOf(sender).install(source, text(to), known);
        } finally {
          settings.setInstalled(name, known);
        }
      });
    },
  );
}

function registerPrograms(handle: Handle): void {
  const keyOf = ({ name }: RunningPackage, id: unknown): string => `${name}/${text(id)}`;

  handle(IpcChannel.FindProgram, 'programs', ({ programs }, _item, command: unknown) =>
    programs.find(text(command)),
  );
  handle(
    IpcChannel.StartProgram,
    'programs',
    ({ programs }, item, id: unknown, command: unknown) => {
      if (!isProgramCommand(command)) throw new TypeError('Expected a program with its arguments');
      programs.start(keyOf(item, id), command);
    },
  );
  handle(IpcChannel.ReadProgram, 'programs', ({ programs }, item, id: unknown) =>
    programs.read(keyOf(item, id)),
  );
  handle(IpcChannel.WriteProgram, 'programs', ({ programs }, item, id: unknown, input: unknown) =>
    programs.write(keyOf(item, id), text(input)),
  );
  handle(IpcChannel.StopProgram, 'programs', ({ programs }, item, id: unknown) =>
    programs.stop(keyOf(item, id)),
  );
}
