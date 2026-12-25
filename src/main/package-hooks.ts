// What packages that extend the editor ask of the main process, for the calls in `editor-api.ts`.
import { app, ipcMain, shell, type IpcMainInvokeEvent } from 'electron';
import { join } from 'node:path';
import { IpcChannel } from '../shared/ipc';
import { isPackagesInPlay } from '../shared/package-play';
import { isPackageTools } from '../shared/package-tools';
import type { PackageUse } from '../shared/packages';
import {
  programFilesProblem,
  type ProgramDownload,
  type ProgramFiles,
} from '../shared/program-files';
import { isProgramCommand } from '../shared/programs';
import { isScriptBundleOptions } from '../shared/script-bundle';
import type { StepFolder } from '../shared/build';
import { isStepAnswer } from './build/build-actions';
import type { BuildSteps } from './build/build-steps';
import type { EditorWindow } from './editor-window';
import { linkedFolder, requirePackage, type RunningPackage } from './projects/package-permission';
import { PackageFiles, ProjectFiles } from './projects/project-files';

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
  registerBuildSteps(requireSender);
  // The window puts together what all packages show there, which needs no permission.
  ipcMain.handle(IpcChannel.ShowInPlay, (event, state: unknown) => {
    if (!isPackagesInPlay(state)) throw new TypeError('Expected what packages show in games');
    requireSender(event).showInPlay(state);
  });
  // The chats only get those of packages that may do that.
  ipcMain.handle(IpcChannel.SetPackageTools, (event, tools: unknown) => {
    if (!isPackageTools(tools)) throw new TypeError('Expected tools of packages');
    requireSender(event).setPackageTools(tools);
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

/** What a step does while a build waits for it. The build looked at the permission before. */
function registerBuildSteps(requireSender: (event: IpcMainInvokeEvent) => EditorWindow): void {
  const stepsOf = (event: IpcMainInvokeEvent): BuildSteps => {
    const { buildSteps } = requireSender(event);
    if (!buildSteps) throw new Error('This step of the build is over.');
    return buildSteps;
  };
  const folderOf = (folder: unknown): StepFolder => {
    if (folder !== 'game' && folder !== 'output') throw new TypeError('Expected game or output');
    return folder;
  };

  ipcMain.handle(IpcChannel.AnswerBuildStep, (event, id: unknown, answer: unknown) => {
    if (!isStepAnswer(answer)) throw new TypeError('Expected how a step went');
    // Nobody waits for it after the build was cancelled.
    requireSender(event).buildSteps?.answer(text(id), answer);
  });
  ipcMain.handle(
    IpcChannel.BuildStepProgress,
    (event, id: unknown, message: unknown, part: unknown) => {
      const known = typeof part === 'number' ? part : null;
      requireSender(event).buildSteps?.tell(text(id), text(message), known);
    },
  );
  ipcMain.handle(IpcChannel.ListBuildFiles, (event, id: unknown, folder: unknown) =>
    stepsOf(event).list(text(id), folderOf(folder)),
  );
  ipcMain.handle(IpcChannel.ReadBuildFile, (event, id: unknown, folder: unknown, path: unknown) =>
    stepsOf(event).read(text(id), folderOf(folder), text(path)),
  );
  ipcMain.handle(
    IpcChannel.WriteBuildFile,
    (event, id: unknown, path: unknown, contents: unknown) => {
      const written = contents instanceof Uint8Array ? contents : text(contents);
      return stepsOf(event).write(text(id), text(path), written);
    },
  );
  ipcMain.handle(IpcChannel.CopyBuildFile, (event, id: unknown, from: unknown, to: unknown) =>
    stepsOf(event).copy(text(id), text(from), text(to)),
  );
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

  handle(IpcChannel.ListProjectFiles, 'files', (sender, _item, folder: unknown, isDeep) =>
    filesOf(sender).list(text(folder), isDeep !== false),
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
  /** The files of a package that the project links, which needs nothing itself to be read. */
  const packageOf = ({ session }: EditorWindow, name: unknown): PackageFiles =>
    new PackageFiles(text(name), linkedFolder(session.packages, text(name)));
  handle(IpcChannel.ListPackageFiles, 'files', (sender, _item, name: unknown, folder: unknown) =>
    packageOf(sender, name).list(text(folder)),
  );
  handle(IpcChannel.ReadPackageFile, 'files', (sender, _item, name: unknown, path: unknown) =>
    packageOf(sender, name).read(text(path)),
  );
  handle(
    IpcChannel.InstallProjectFiles,
    'files',
    (sender, { name }, other: unknown, from: unknown, to: unknown, replaces: unknown) => {
      const source = packageOf(sender, other).locate(text(from));
      const { settings } = sender.session;
      return change(sender, async () => {
        const known = settings.readInstalled(name);
        try {
          return await filesOf(sender).install(source, text(to), known, replaces === true);
        } finally {
          settings.setInstalled(name, known);
        }
      });
    },
  );
  handle(IpcChannel.BundleScripts, 'files', async ({ session }, { name }, options: unknown) => {
    if (!isScriptBundleOptions(options)) throw new TypeError('Expected what to make of scripts');
    const folder = join(app.getPath('userData'), 'script-bundles');
    // It brings Vite with it, which Easel does not need to start.
    const { bundleScripts } = await import('./build/bundle-scripts');
    return bundleScripts(session.project.path, name, options, folder);
  });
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

  const running = new Map<string, AbortController>();
  handle(
    IpcChannel.DownloadProgram,
    'programs',
    async ({ window, downloads }, item, id: unknown, files: unknown) => {
      const problem = programFilesProblem(files);
      if (problem !== null) throw new Error(problem);
      const key = keyOf(item, id);
      const cancel = new AbortController();
      running.set(key, cancel);
      const onProgress = (part: number): void => {
        const progress: ProgramDownload = { id: text(id), part };
        if (!window.isDestroyed()) window.webContents.send(IpcChannel.DownloadProgress, progress);
      };
      try {
        const { signal } = cancel;
        return await downloads.get(item.name, files as ProgramFiles, { signal, onProgress });
      } finally {
        running.delete(key);
      }
    },
  );
  handle(IpcChannel.StopDownload, 'programs', (_sender, item, id: unknown) =>
    running.get(keyOf(item, id))?.abort(new Error('The download was cancelled.')),
  );
}
