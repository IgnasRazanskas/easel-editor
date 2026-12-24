import {
  describeNeed,
  fitsVersion,
  isPreviewVersion,
  worksLike,
  compareVersions,
  type PackageVersion,
} from '../../shared/packages';
import type { PackageDependency } from './package-needs';
import { labelOf, unusableReason, type PackageState } from './package-states';
import { isSameRepository } from './repository-url';

/** Where the packages come from that a project does not have yet. */
export interface PackageSource {
  /** The versions in a repository, newest first, and then its default branch. */
  versions(url: string): Promise<readonly PackageVersion[]>;
  describe(name: string, url: string, version: PackageVersion): Promise<PackageState>;
  /** Whether a commit is part of a repository. */
  has(url: string, commit: string): Promise<boolean>;
  /** The folder of the user for a package of this name. */
  folder(name: string): PackageState | undefined;
}

/**
 * Packages of a project that cannot be used together. The message is for the user. It has no name of
 * its own, because Electron would write that in front of it.
 */
export class PackageConflict extends Error {
  constructor(message: string) {
    super(`${message} Nothing was changed.`);
  }
}

export interface Resolution {
  /** All packages of the project after the change. */
  packages: ReadonlyMap<string, PackageState>;
  /** What does not fit, but only because of a folder that the user works on. */
  warnings: string[];
}

/** A package that needs another one. */
interface Demand {
  by: PackageState;
  need: PackageDependency;
}

/** Enough for any real project. It ends packages that keep changing each other. */
const MAX_STEPS = 500;
/** How many versions are looked at that may need a newer Easel. */
const MAX_TRIES = 10;

/**
 * Works out which packages a project has after one was added or changed. What fits stays as it is.
 * What is missing or too old is taken from its repository: the newest version that fits.
 * Rejects with a {@link PackageConflict} if there is no such version, or no single one for all.
 * @param chosen The package that the user chose, in the version that they chose.
 */
export async function resolvePackages(
  current: readonly PackageState[],
  chosen: PackageState,
  source: PackageSource,
): Promise<Resolution> {
  return new Resolver(current, chosen, source).run();
}

class Resolver {
  private readonly packages: Map<string, PackageState>;
  private readonly before: ReadonlySet<string>;
  private readonly warnings = new Set<string>();

  constructor(
    current: readonly PackageState[],
    private readonly chosen: PackageState,
    private readonly source: PackageSource,
  ) {
    this.packages = new Map(current.map((state) => [state.name, state]));
    this.before = new Set(this.packages.keys());
    this.packages.set(chosen.name, chosen);
  }

  async run(): Promise<Resolution> {
    // Only what the change reaches, so that it can be made in a project with other problems.
    const changed = [this.chosen.name];
    for (let steps = 0; changed.length > 0; steps += 1) {
      if (steps > MAX_STEPS) {
        throw new PackageConflict(`The packages that ${labelOf(this.chosen)} needs do not settle.`);
      }
      const name = changed.shift()!;
      const needed = this.packages.get(name)?.needs.dependencies ?? [];
      for (const other of [name, ...needed.map((need) => need.name)]) {
        if (await this.settle(other)) changed.push(other);
      }
    }
    this.dropUnneeded();
    this.checkOrder();
    return { packages: this.packages, warnings: [...this.warnings] };
  }

  /** What is needed of a package by those that the project has. */
  private demandsOn(name: string): Demand[] {
    return [...this.packages.values()].flatMap((by) =>
      by.needs.dependencies.filter((need) => need.name === name).map((need) => ({ by, need })),
    );
  }

  /** Makes a package fit what others need of it. @returns Whether it was changed. */
  private async settle(name: string): Promise<boolean> {
    const existing = this.packages.get(name);
    const all = this.demandsOn(name).filter(({ need }) => existing || !need.optional);
    if (all.length === 0) return false;
    const demands = this.agree(name, all);
    if (!existing) return this.pick(name, demands);

    const misfits = all.filter(({ need }) => !fitsVersion(existing.version, need.version));
    const isFirm = ({ by }: Demand): boolean => !existing.isFolder && !by.isFolder;
    for (const demand of misfits.filter((other) => !isFirm(other))) this.warn(demand, existing);
    if (!existing.isFolder) await this.checkAddress(existing, demands);
    const misfit = misfits.find(isFirm) ?? misfits[0];
    if (!misfit || existing.isFolder) return false;

    const isUsers = name === this.chosen.name || !existing.auto;
    const canMove = name !== this.chosen.name && worksLike(existing.version, misfit.need.version);
    if (isUsers && !canMove) {
      if (!isFirm(misfit)) return false;
      const has = `${this.sentence(misfit)} This project ${name === this.chosen.name ? 'would get' : 'uses'} ${labelOf(existing) + (existing.version ? '' : ', which does not say its version')}.`;
      throw new PackageConflict(has);
    }
    return this.pick(name, demands);
  }

  /**
   * The demands that one version can meet. Those of folders that the user works on do not keep
   * others from being met.
   */
  private agree(name: string, all: readonly Demand[]): Demand[] {
    const firm = all.filter(({ by }) => !by.isFolder);
    const [first, ...others] = firm.length > 0 ? firm : all;
    const agreed = [first!];
    for (const demand of others) {
      if (worksLike(first!.need.version, demand.need.version)) agreed.push(demand);
      else if (firm.length > 0) {
        throw new PackageConflict(
          `${this.sentence(first!)} ${this.sentence(demand)} A project has one version of a package, and none fits both.`,
        );
      } else this.warnings.add(this.sentence(demand));
    }
    return agreed;
  }

  private warn(demand: Demand, existing: PackageState): void {
    this.warnings.add(`${this.sentence(demand)} This project has ${labelOf(existing)}.`);
  }

  /** Two packages can have the same name. A repository can also have two addresses. */
  private async checkAddress(existing: PackageState, demands: readonly Demand[]): Promise<void> {
    const { url, pin, title } = existing;
    if (url === undefined) return;
    for (const { by, need } of demands) {
      if (isSameRepository(url, need.url)) continue;
      if (pin && (await this.source.has(need.url, pin.commit).catch(() => false))) continue;
      throw new PackageConflict(
        `${labelOf(by)} needs ${title} from ${need.url}, but this project has the one from ${url}. Two packages cannot have the same name.`,
      );
    }
  }

  /** Takes the newest version that fits. @returns True. */
  private async pick(name: string, demands: readonly Demand[]): Promise<true> {
    const existing = this.packages.get(name);
    const [{ need: first }] = demands as [Demand];
    const own = existing ? undefined : this.source.folder(name);
    if (own) {
      this.packages.set(name, { ...own, url: first.url, isFolder: true, auto: true });
      for (const demand of demands) {
        if (!fitsVersion(own.version, demand.need.version)) this.warn(demand, own);
      }
      return true;
    }
    const newest = demands.reduce((a, b) =>
      compareVersions(a.need.version, b.need.version) < 0 ? b : a,
    );
    const versions = await this.source.versions(first.url);
    const tags = versions.filter(({ branch }) => !branch);
    const fitting = tags.filter((version) => fitsVersion(version.name, newest.need.version));
    const candidates = [
      ...fitting.filter((version) => !isPreviewVersion(version.name)),
      ...fitting.filter((version) => isPreviewVersion(version.name)),
      // A repository without versions only has what its package.json says.
      ...(tags.length === 0 ? versions : []),
    ];
    let problem = '';
    for (const candidate of candidates.slice(0, MAX_TRIES)) {
      const state = await this.source.describe(name, first.url, candidate);
      if (!fitsVersion(state.version, newest.need.version)) continue;
      const reason = unusableReason(state);
      if (reason !== null) {
        problem ||= ` ${reason}`;
        continue;
      }
      const picked = { ...state, auto: existing?.auto ?? !existing };
      await this.checkAddress(picked, demands);
      this.packages.set(name, picked);
      return true;
    }
    const latest = tags[0]?.name ?? 'none';
    const lack = problem || ` The newest version at ${first.url} is ${latest}.`;
    throw new PackageConflict(`${this.sentence(newest)} There is none to use.${lack}`);
  }

  /** What was only needed by a version that is not used after all. */
  private dropUnneeded(): void {
    const needed = neededNames([...this.packages.values()]);
    for (const { name, auto } of [...this.packages.values()]) {
      if (auto && !needed.has(name) && !this.before.has(name)) this.packages.delete(name);
    }
  }

  /** Packages start after those that they need, so they cannot need each other. */
  private checkOrder(): void {
    const done = new Set<string>();
    const visit = (name: string, path: readonly string[]): void => {
      const state = this.packages.get(name);
      if (!state || done.has(name)) return;
      if (path.includes(name)) {
        const circle = path.slice(path.indexOf(name)).map((n) => this.packages.get(n)!.title);
        throw new PackageConflict(
          circle.length === 2
            ? `${circle.join(' and ')} need each other, so neither can start first.`
            : `${circle.join(', ')} need each other in a circle, so none can start first.`,
        );
      }
      for (const need of state.needs.dependencies) visit(need.name, [...path, name]);
      done.add(name);
    };
    visit(this.chosen.name, []);
  }

  private sentence({ by, need }: Demand): string {
    return needSentence(by, need, this.packages.get(need.name)?.title);
  }
}

/** Such as `Inventory 1.3.0 needs Voice Chat 1.2.0 or a newer 1.x.` */
export function needSentence(by: PackageState, need: PackageDependency, title = need.name): string {
  return `${labelOf(by)} needs ${title} ${describeNeed(need.version)}.`;
}

/**
 * Some packages, and all that those need.
 * @param roots The names to start with. Without them, the packages that the user chose.
 */
export function neededNames(
  packages: readonly PackageState[],
  roots = packages.filter(({ auto }) => !auto).map(({ name }) => name),
): ReadonlySet<string> {
  const byName = new Map(packages.map((state) => [state.name, state]));
  const needed = new Set<string>();
  const visit = (name: string): void => {
    const state = byName.get(name);
    if (!state || needed.has(name)) return;
    needed.add(name);
    for (const need of state.needs.dependencies) visit(need.name);
  };
  for (const name of roots) visit(name);
  return needed;
}

/** The packages that do not work without another one. */
export function dependentsOf(name: string, packages: readonly PackageState[]): PackageState[] {
  return packages.filter(
    (state) =>
      state.name !== name &&
      state.needs.dependencies.some((need) => need.name === name && !need.optional),
  );
}
