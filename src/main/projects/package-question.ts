import type { OutdatedFiles } from './game-files';

/** Something to ask the user in a window of the system. The last button cancels. */
export interface Question {
  message: string;
  detail: string;
  buttons: string[];
}

/** What a change of a package brings with it. */
export interface PackageChangePlan {
  /** What happens to the package that the user chose. */
  verb: 'Import' | 'Use';
  /** Its title and version. */
  label: string;
  /** What happens to other packages, in a sentence for each. */
  others?: string[];
  /** What changes for scenes that use components of the packages, in a sentence for each. */
  components?: string[];
  outdated: OutdatedFiles;
}

/** Asks about what the user did not choose themselves. Null if there is nothing like that. */
export function questionAbout(plan: PackageChangePlan): Question | null {
  const { verb, label, others = [], components = [], outdated } = plan;
  const { changed, hasRuntime } = outdated;
  const parts: string[] = [];
  if (others.length > 0) {
    parts.push(
      `It needs other packages:\n${listOf(others)}\n\nTheir code runs in your game too, so only go on if you trust who made them.`,
    );
  }
  if (components.length > 0) {
    parts.push(
      `It changes components that your scenes and prefabs may have:\n${listOf(components)}`,
    );
  }
  if (hasRuntime) {
    parts.push(
      'It needs newer files of Easel in this project: easel-packages.mjs, ' +
        '.easel/refresh-prefabs.mjs and those in src/easel/. Everything else stays as it is, ' +
        'also src/main.js and vite.config.js.',
    );
  }
  if (changed.length > 0) {
    const why = hasRuntime
      ? 'Someone changed these files since Easel wrote them:'
      : 'It needs a newer version of these files, so that npm run dev and builds use the same version of a package as Easel. Someone changed them:';
    parts.push(
      `${why}\n${listOf(changed)}\n\nThey go to the trash of your computer, where you can look up the changes.`,
    );
  }
  if (parts.length === 0) return null;
  const accept = changed.length > 0 ? 'Replace Anyway' : verb;
  return {
    message: `${verb} ${label}?`,
    detail: parts.join('\n\n'),
    buttons: [accept, 'Cancel'],
  };
}

export function listOf(lines: readonly string[]): string {
  return lines.map((line) => `• ${line}`).join('\n');
}
