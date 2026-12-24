/** The released versions of Easel, which the launcher lists in its changelog. */

import { compareVersions } from './packages';

export interface Release {
  /** Such as `0.2.0`. */
  version: string;
  /** When it was released, as an ISO date. */
  date: string;
  /** What is new in it, as Markdown. */
  notes: string;
}

export interface Changelog {
  /** The version of Easel that is running. */
  current: string;
  /** All that were found when Easel last looked, the newest first. */
  releases: Release[];
  /** The page to download them from. */
  downloads: string;
}

/** The releases that are newer than the Easel that is running. */
export function newerReleases({ current, releases }: Changelog): Release[] {
  return releases.filter(({ version }) => compareVersions(version, current) > 0);
}
