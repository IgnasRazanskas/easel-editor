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
  outdated: OutdatedFiles;
}

/** Asks about what the user did not choose themselves. Null if there is nothing like that. */
export function questionAbout({ verb, label, outdated }: PackageChangePlan): Question | null {
  const { changed, hasRuntime } = outdated;
  const parts: string[] = [];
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

function listOf(lines: readonly string[]): string {
  return lines.map((line) => `• ${line}`).join('\n');
}
