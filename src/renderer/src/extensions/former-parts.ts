import { FORMER_PARTS, type FormerPart } from '../../../shared/former-parts';
import type { LocalPackage } from '../../../shared/packages';
import { icon } from '../ui/icons';
import type { PackageOffer } from '../ui/package-manager';
import type { PackageCommands } from './commands';

export interface FormerPartsOptions {
  commands: PackageCommands;
  /** The names of the packages that the project lacks for what it uses. */
  find(): Promise<string[]>;
  /** Asks the user whether to add the package from this repository. */
  offer(url: string, about: PackageOffer): Promise<boolean>;
}

/**
 * Leads to the packages of what Easel once had itself: with the menu item from then, until the
 * package that adds the same one is there, and with a question when a project needs the package.
 */
export class FormerParts {
  private linked = new Set<string>();

  constructor(private readonly options: FormerPartsOptions) {
    for (const part of FORMER_PARTS) this.addCommand(part);
  }

  /** Call when the packages of the project may have changed. */
  update(links: readonly LocalPackage[]): void {
    this.linked = new Set(links.filter(({ linked }) => linked).map(({ name }) => name));
    this.options.commands.update();
  }

  /** Call once the project is open. Resolves when the user has answered. */
  async askForMissing(): Promise<void> {
    const missing = await this.options.find();
    for (const part of FORMER_PARTS.filter((part) => missing.includes(part.package))) {
      await this.options.offer(part.url, {
        title: `This project needs the package ${part.title}`,
        text: `${part.title} was a part of Easel, and is a package of its own now. Your files and names stay as they are. Without the package, ${part.loss}.`,
      });
    }
  }

  private addCommand(part: FormerPart): void {
    const isLinked = (): boolean => this.linked.has(part.package);
    this.options.commands.add({
      id: `easel/${part.package}`,
      title: part.menuItem,
      group: part.title,
      menu: 'file',
      shortcut: '',
      keys: null,
      icon: () => icon('prefab'),
      forObjects: false,
      get isHidden() {
        return isLinked();
      },
      isEnabled: () => true,
      run: () =>
        void this.options.offer(part.url, {
          title: `${part.title} is a package`,
          text: `Add it to this project, then choose File ▸ ${part.menuItem} again.`,
        }),
    });
  }
}
