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
