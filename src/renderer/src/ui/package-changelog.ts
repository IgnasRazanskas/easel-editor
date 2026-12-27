import { notesOf } from '../../../shared/package-changelog';
import { compareVersions, isVersionName, type CatalogPackage } from '../../../shared/packages';
import { h } from './dom';
import { releaseNotes, type ReleaseNotes } from './release-notes';
import { button } from './settings-dialog';

/** How many versions are shown at first. */
const SHOWN = 5;

/**
 * What is new in the versions of a package. Those that are newer than the one of the project are
 * open. Null for a folder without a changelog.
 */
export function packageChangelog(item: CatalogPackage): HTMLElement | null {
  const { changelog = [], online, linked, available, info } = item;
  const versions = online?.versions ?? [];
  if (changelog.length === 0) {
    if (versions.length === 0) return null;
    return section(h('p', { text: 'Its author has not written what is new in the versions.' }));
  }
  const isPublished = (version: string): boolean =>
    versions.some(({ name }) => compareVersions(name, version) === 0);
  const releases: ReleaseNotes[] = [
    ...versions.map(({ name, date }) => ({
      ...{ version: name, date },
      notes: notesOf(changelog, name),
    })),
    ...changelog.filter(({ version }) => !isPublished(version)),
  ].sort((a, b) => compareVersions(b.version, a.version));

  const downloaded = online?.downloaded;
  const used = linked && available ? (downloaded?.name ?? info?.version ?? '') : '';
  const order = ({ version }: ReleaseNotes): number =>
    isVersionName(used) ? compareVersions(version, used) : -1;
  // What a folder of the user has is not something to update to.
  const isNew = (release: ReleaseNotes): boolean =>
    !!downloaded && order(release) > 0 && isPublished(release.version);
  const hasNews = releases.some(isNew);
  const elements = releases.map((release, i) =>
    releaseNotes(release, {
      isNew: isNew(release),
      mark: order(release) === 0 && 'Used here',
      isOpen: hasNews ? isNew(release) : i === 0,
    }),
  );
  const older = elements.slice(SHOWN);
  if (older.length === 0) return section(...elements);
  const text = older.length === 1 ? 'Show 1 Older Version' : `Show ${older.length} Older Versions`;
  const more = button(text, () => more.replaceWith(...older));
  return section(...elements.slice(0, SHOWN), more);
}

function section(...content: HTMLElement[]): HTMLElement {
  const heading = h('h4', { text: 'Changelog' });
  const attrs = { 'aria-label': 'Changelog' };
  return h('section', { class: 'package-changelog', attrs }, heading, ...content);
}
