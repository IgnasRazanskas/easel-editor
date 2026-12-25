import {
  packageTitle,
  whyNotAllowed,
  type LocalPackage,
  type PackageUse,
} from '../../shared/packages';

/** A package whose editor code runs, with its folder on this computer. */
export type RunningPackage = LocalPackage & { folder: string };

/**
 * Finds a package that asks for something outside of the window. The window refuses what is not allowed
 * itself, so this is for a package that was changed or turned off meanwhile.
 * @throws A message for the author of the package, unless it may do that.
 */
export function requirePackage(
  packages: readonly LocalPackage[],
  name: string,
  use: PackageUse,
): RunningPackage {
  const item = packages.find((other) => other.name === name);
  const { folder, linked, available, editor } = item ?? {};
  const isUsable = linked && available && folder;
  const problem = whyNotAllowed(
    item ? packageTitle(item) : name,
    isUsable ? editor : undefined,
    use,
  );
  if (!item || !folder || problem !== null) throw new Error(problem ?? `${name} is gone.`);
  return { ...item, folder };
}

/**
 * The folder of a package that the project links, whatever that package itself may do.
 * @throws A message for the author of the package that asks.
 */
export function linkedFolder(packages: readonly LocalPackage[], name: string): string {
  const item = packages.find((other) => other.name === name);
  if (!item?.linked) throw new Error(`The project does not link the package ${name}.`);
  if (!item.available || !item.folder) {
    throw new Error(`The package ${packageTitle(item)} is not on this computer.`);
  }
  return item.folder;
}

/** Whether a package may do something outside of the window. */
export function packageCan(
  packages: readonly LocalPackage[],
  name: string,
  use: PackageUse,
): boolean {
  try {
    return Boolean(requirePackage(packages, name, use));
  } catch {
    return false;
  }
}
