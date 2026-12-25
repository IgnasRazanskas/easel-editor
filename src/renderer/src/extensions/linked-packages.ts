import { neededFirst, packageTitle, type LocalPackage } from '../../../shared/packages';
import type { LinkedPackage } from './editor-api';

/** The packages of the open project, as packages see each other. */
export class LinkedPackages {
  private packages: readonly LinkedPackage[] = [];
  /** To tell whether something changed, as they are read again with every change of the project. */
  private text = '[]';
  private readonly listeners = new Set<() => void>();

  update(links: readonly LocalPackage[]): void {
    const next = neededFirst(links.filter(({ linked }) => linked)).map(describe);
    const text = JSON.stringify(next);
    if (text === this.text) return;
    this.text = text;
    this.packages = next;
    for (const listener of [...this.listeners]) listener();
  }

  /** A copy, which the package that asks can change. */
  list(): LinkedPackage[] {
    return structuredClone([...this.packages]);
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }
}

function describe(item: LocalPackage): LinkedPackage {
  const { name, info, folder, available, needs = [], editor, components = [] } = item;
  const { uses = [], can = [], allowed } = editor ?? {};
  const isAllowed = (use: (typeof uses)[number]): boolean => allowed === true && can.includes(use);
  return {
    ...{ name, title: packageTitle(item), version: info?.version ?? '' },
    folder: available && folder !== null ? folder.replaceAll('\\', '/') : null,
    needs: needs.map((need) => need.name),
    can: uses.filter(isAllowed),
    wants: uses.filter((use) => !isAllowed(use)),
    components: components as unknown as LinkedPackage['components'],
  };
}
