/**
 * Parts that Easel had itself before they became packages. The files of projects from then have
 * names that packages do not get, and go on working with the package that has them now.
 */
export interface FormerPart {
  /** The name of the package, by which code imports it. */
  package: string;
  title: string;
  /** The address of its repository. */
  url: string;
  /** Types of components without the name of the package in front. */
  components: readonly string[];
  /** Folders of a project that only this part made. */
  folders: readonly string[];
  /** What a script that uses it has in it. */
  code: RegExp;
  /** What the files of Easel in a game call if they still have the part themselves. */
  startup: string;
  /** Files of a game that scripts import it from. They pass on the package. */
  modules: readonly string[];
  /** The item in the **File** menu, which the package adds too. */
  menuItem: string;
  /** Its panel, and the name of that in the package. */
  panel: { was: string; is: string };
  /** What it made in a build: the folder of that, which is also the name of the step in the package. */
  buildStep: { id: string; title: string };
  /** What is missing without the package, as a sentence for the user. */
  loss: string;
}

export const FORMER_PARTS: readonly FormerPart[] = [
  {
    package: 'easel-net',
    title: 'Multiplayer',
    url: 'https://github.com/IgnasRazanskas/easel-multiplayer',
    components: ['network-object'],
    folders: ['server/crates/easel-net'],
    code: /\b(?:app|entity)\.network\b|\{[^{}]*\bnetwork\b[^{}]*\}\s*=\s*this\.(?:app|entity)\b|\/easel\/network(?:\.js)?['"]/,
    startup: 'initNetwork(',
    modules: ['src/easel/network.js', 'src/easel/network.d.ts'],
    menuItem: 'Add Multiplayer Server…',
    panel: { was: 'serverConsole', is: 'server' },
    buildStep: { id: 'server', title: 'Multiplayer server' },
    loss: 'games are not connected in Play, and Easel neither runs nor builds the server',
  },
];

/** The package that a type of component without a name in front belongs to. */
export function formerOwner(type: string): string | null {
  return FORMER_PARTS.find(({ components }) => components.includes(type))?.package ?? null;
}
