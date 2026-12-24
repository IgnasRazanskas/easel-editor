// What packages that extend the editor ask of the main process, for the calls in `editor-api.ts`.
import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import { IpcChannel } from '../shared/ipc';
import type { PackageUse } from '../shared/packages';
import { isProgramCommand } from '../shared/programs';
import type { EditorWindow } from './editor-window';
import { requirePackage, type RunningPackage } from './projects/package-permission';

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
