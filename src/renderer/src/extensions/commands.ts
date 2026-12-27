import type { PackageCommand } from '../../../shared/ipc';
import { isPressed, type Shortcut } from '../../../shared/shortcuts';
import type { GameObject } from '../core/game-object';
import type { MenuEntry } from '../ui/context-menu';

export interface EditorCommand extends Omit<PackageCommand, 'menu'> {
  /** Where it is. `create` is what adds objects, in the Hierarchy, and `play` the arrow beside Play. */
  readonly menu: PackageCommand['menu'] | 'create' | 'play' | 'none';
  /** Whether it is left out everywhere for now. */
  readonly isHidden: boolean;
  readonly icon: () => SVGElement;
  /** What `shortcut` says, or null if that is empty. */
  readonly keys: Shortcut | null;
  /** Whether it is in the menu of the selected objects too. */
  readonly forObjects: boolean;
  /** Neither of these throws. */
  readonly isEnabled: () => boolean;
  /** @param parent The object that a new one goes into. */
  readonly run: (parent: GameObject | null) => void;
}

/** The commands that packages add: in menus of the window and of objects, and with keys. */
export class PackageCommands {
  private readonly commands = new Map<string, EditorCommand>();
  private isWaiting = false;

  /** @param show Updates the menus of the window. */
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
    if (!command || command.isHidden || !command.isEnabled()) return false;
    command.run(null);
    return true;
  }

  /** @returns Whether the keys are those of a command. */
  handleShortcut(e: KeyboardEvent): boolean {
    for (const { keys, isEnabled, run } of this.shown) {
      if (!keys || !isPressed(keys, e) || !isEnabled()) continue;
      if (!e.repeat) run(null);
      return true;
    }
    return false;
  }

  /** Entries for the menu of the selected objects, with a line before them. */
  objectEntries(): MenuEntry[] {
    const entries = this.shown
      .filter((command) => command.forObjects)
      .map(({ title, shortcut, isEnabled, run }): MenuEntry => {
        return { label: title, shortcut, disabled: !isEnabled(), action: () => run(null) };
      });
    return entries.length > 0 ? [{ separator: true }, ...entries] : [];
  }

  /** Entries for the menu that creates objects, with a line before them. */
  createEntries(parent: GameObject | null): MenuEntry[] {
    const entries = this.shown
      .filter(({ menu }) => menu === 'create')
      .map(({ title, icon, isEnabled, run }): MenuEntry => {
        return { label: title, icon, disabled: !isEnabled(), action: () => run(parent) };
      });
    return entries.length > 0 ? [{ separator: true }, ...entries] : [];
  }

  private get shown(): EditorCommand[] {
    return [...this.commands.values()].filter(({ isHidden }) => !isHidden);
  }

  /** Call when a command has another title, or is hidden. Once for all changes in one go. */
  update(): void {
    if (this.isWaiting) return;
    this.isWaiting = true;
    queueMicrotask(() => {
      this.isWaiting = false;
      this.show(
        this.shown.flatMap(({ id, title, group, shortcut, menu }) =>
          menu === 'packages' || menu === 'file' ? [{ id, title, group, shortcut, menu }] : [],
        ),
      );
    });
  }
}
