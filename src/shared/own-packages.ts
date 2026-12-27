/** Packages from the makers of Easel that may do what other packages may not. */
export interface OwnPackage {
  /** The name of the package, by which code imports it. It may start with `easel`. */
  name: string;
  /** The address of its repository. */
  url: string;
  /** Types of components without the name of the package in front. */
  components: readonly string[];
}

export const OWN_PACKAGES: readonly OwnPackage[] = [
  {
    name: 'easel-net',
    url: 'https://github.com/IgnasRazanskas/easel-multiplayer',
    components: ['network-object'],
  },
];

/** The package that a type of component without a name in front belongs to. */
export function ownerOfType(type: string): string | null {
  return OWN_PACKAGES.find(({ components }) => components.includes(type))?.name ?? null;
}
