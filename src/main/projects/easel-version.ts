import { compareVersions, isVersionName } from '../../shared/packages';
import type { Release } from '../../shared/updates';
import type { Question } from './package-question';

/**
 * The number of how Easel writes the files of a project. An Easel with a lower number refuses to
 * open the project, so it goes up by one only when an older Easel would misread or break the files,
 * and then this Easel has to bring those of the lower numbers up to date. What an older Easel only
 * ignores, such as a new field, does not need it: opening a newer project warns about that anyway.
 */
export const PROJECT_FORMAT = 1;

/** Which Easel a project is of: the one that had it open last. */
export interface ProjectEasel {
  version: string;
  /** The {@link PROJECT_FORMAT} of that Easel. */
  format: number;
}

/**
 * The version to note in projects by an Easel that runs from its source. That has the number of the
 * last release until the next one, but can write what that release does not know. So it is a
 * preview: of this version if it is not released yet, and else of the one after it.
 */
export function developmentVersion(current: string, releases: readonly Release[]): string {
  const isReleased = releases.some(({ version }) => compareVersions(version, current) >= 0);
  if (!isReleased) return `${current}-dev`;
  const [major, minor, patch] = current.split('.');
  return `${major}.${minor}.${Number(patch) + 1}-dev`;
}

/**
 * Whether a project was last open in a newer Easel than this one. One that runs from its source is
 * not older than the installer that was made of it, which has the same number.
 */
export function isNewerEasel({ version, format }: ProjectEasel, running: string): boolean {
  return format > PROJECT_FORMAT || compareVersions(version, running.replace(/-dev$/, '')) > 0;
}

export type NewerProjectAnswer = 'download' | 'open' | 'cancel';

/** Asks what to do with a project that is of a newer Easel than the one that is running. */
export function questionAboutNewer(
  name: string,
  easel: ProjectEasel,
  running: string,
): Question & { answers: NewerProjectAnswer[] } {
  const message = `“${name}” is of a newer Easel`;
  const versions = `It was last used with Easel ${easel.version}, and this is Easel ${running}.`;
  if (easel.format > PROJECT_FORMAT) {
    return {
      message,
      detail: `${versions} This version cannot read its files. Install the newer one to open it.`,
      buttons: ['Download Easel', 'Cancel'],
      answers: ['download', 'cancel'],
    };
  }
  return {
    message,
    detail:
      `${versions} This version may not open some of its scenes, and what it does not know is ` +
      'lost when you save them.\n\nInstall the newer one, or make a copy of the project before ' +
      `you open it here. If you open it, it becomes a project of Easel ${running}, and you are not ` +
      'asked again.',
    buttons: ['Download Easel', 'Open Anyway', 'Cancel'],
    answers: ['download', 'open', 'cancel'],
  };
}

/** Reads what {@link ProjectEasel} a project notes. Null if it notes none that makes sense. */
export function parseProjectEasel(value: Record<string, unknown>): ProjectEasel | null {
  const { version, format } = value;
  if (typeof version !== 'string' || !isVersionName(version)) return null;
  return { version, format: Number.isSafeInteger(format) ? (format as number) : 1 };
}
