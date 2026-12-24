import type { PackageCommand } from '../../../shared/ipc';
import { isPressed, type Shortcut } from '../../../shared/shortcuts';
import type { MenuEntry } from '../ui/context-menu';

export interface EditorCommand extends PackageCommand {
  /** What `shortcut` says, or null if that is empty. */
  readonly keys: Shortcut | null;
  /** Whether it is in the menu of the selected objects too. */
  readonly forObjects: boolean;
  /** Neither of these throws. */
  readonly isEnabled: () => boolean;
  readonly run: () => void;
}

/** The commands that packages add: in the Packages menu, in menus of objects and with keys. */
export class PackageCommands {
  private readonly commands = new Map<string, EditorCommand>();
  private isWaiting = false;

  /** @param show Updates the Packages menu of the window. */
  constructor(private readonly show: (commands: PackageCommand[]) => void) {}

  /** @returns What takes it away. */
  add(command: EditorCommand): () => void {
    const { id } = command;
    this.commands.set(id, command);
    this.update();
    return () => {
      if (this.commands.get(id) !== command) return;
      this.commands.delete(id);
      this.update();
    };
  }

  /** @returns False if there is no such command now, or it cannot be used. */
  run(id: string): boolean {
    const command = this.commands.get(id);
    if (!command?.isEnabled()) return false;
    command.run();
    return true;
  }

  /** @returns Whether the keys are those of a command. */
  handleShortcut(e: KeyboardEvent): boolean {
    for (const { keys, isEnabled, run } of this.commands.values()) {
      if (!keys || !isPressed(keys, e) || !isEnabled()) continue;
      if (!e.repeat) run();
      return true;
    }
    return false;
  }

  /** Entries for the menu of the selected objects, with a line before them. */
  objectEntries(): MenuEntry[] {
    const entries = [...this.commands.values()]
      .filter((command) => command.forObjects)
      .map(({ title, shortcut, isEnabled, run }): MenuEntry => {
        return { label: title, shortcut, disabled: !isEnabled(), action: run };
      });
    return entries.length > 0 ? [{ separator: true }, ...entries] : [];
  }

  /** Once for all commands that a package adds in one go. */
  private update(): void {
    if (this.isWaiting) return;
    this.isWaiting = true;
    queueMicrotask(() => {
      this.isWaiting = false;
      this.show(
        [...this.commands.values()].map(({ id, title, group, shortcut }) => {
          return { id, title, group, shortcut };
        }),
      );
    });
  }
}
