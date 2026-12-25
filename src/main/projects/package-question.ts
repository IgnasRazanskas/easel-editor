import { describeUse, type PackageUse } from '../../shared/packages';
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

/** A package that the user is asked about because of what it brings to the editor. */
export interface EditorRequest {
  title: string;
  /** Where it comes from: the address of a repository, or a folder. */
  source: string;
  /** What it wants to do besides adding to the window. */
  uses: readonly PackageUse[];
  /** False for a package without code for the editor. */
  hasCode: boolean;
  /** True if it runs already, and now wants to do this too. */
  isMore: boolean;
}

/**
 * Asks whether packages may run code in Easel, all with one answer: a package does not work without
 * those that it needs, and nobody reads the third question in a row.
 * @param requests The package that the user knows about, and then those that come with it.
 */
export function questionAboutEditor(requests: readonly EditorRequest[]): Question {
  const [{ title, hasCode, isMore, uses }, ...others] = requests as [
    EditorRequest,
    ...EditorRequest[],
  ];
  const wishes = ({ uses, hasCode, isMore }: EditorRequest): string =>
    listOf([
      ...(isMore || !hasCode ? [] : ['add panels, tools and commands to Easel']),
      ...uses.map((use) => describeUse(use, hasCode)),
    ]);
  const again = (item: EditorRequest): string => (item.isMore ? 'now also wants to' : 'wants to');
  const isInEasel = requests.some(({ hasCode }) => hasCode);
  const isOutside = requests.some(({ uses }) => uses.some((use) => use !== 'ai'));
  const reach = isOutside ? 'everything on this computer that you can' : 'your projects';
  const risks = [
    ...(isInEasel || isOutside
      ? [
          `This code runs ${isInEasel ? 'in Easel itself' : 'on this computer'}, so it can read and change ${reach}.`,
        ]
      : []),
    ...(requests.some(({ uses }) => uses.includes('ai'))
      ? ['Claude or ChatGPT follows the instructions in every chat of this project.']
      : []),
  ];
  const what = hasCode
    ? 'extend the editor'
    : uses.includes('programs')
      ? 'run code on this computer'
      : 'give instructions to the AI';
  const addsToPrograms = requests.some((item) => !item.hasCode && item.uses.includes('programs'));
  const sources = requests.map((request) =>
    others.length > 0 ? `“${request.title}” from ${request.source}` : request.source,
  );
  return {
    message:
      isMore && hasCode ? `Let “${title}” do more in the editor?` : `Let “${title}” ${what}?`,
    detail: [
      `It ${again(requests[0]!)}:\n${wishes(requests[0]!)}`,
      ...others.map(
        (other) => `“${other.title}” comes with it, and ${again(other)}:\n${wishes(other)}`,
      ),
      [...risks, 'Only allow packages from people you trust.'].join(' '),
      others.length > 0 ? `They come from:\n${listOf(sources)}` : `It comes from ${sources[0]}`,
      isMore
        ? 'Without this, it goes on with what you allowed before.'
        : `You can change this later in the Package Manager. Packages work in games either way${addsToPrograms ? ', but without their code for a server' : ''}.`,
    ].join('\n\n'),
    buttons: ['Allow', 'Don’t Allow'],
  };
}

export function listOf(lines: readonly string[]): string {
  return lines.map((line) => `• ${line}`).join('\n');
}
