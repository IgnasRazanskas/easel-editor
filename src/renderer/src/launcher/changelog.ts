import type { UpdatesBridge } from '../../../shared/ipc';
import { newerReleases, type Changelog } from '../../../shared/updates';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import { reasonOf } from '../ui/reason-of';
import { releaseNotes } from '../ui/release-notes';
import './changelog.css';

/** How long after a check the window looks again when it gets the focus. */
const CHECK_INTERVAL = 60 * 60_000;

/**
 * What is new in each version of Easel, and whether there is one to update to: a page of the first
 * window, and what its side bar shows of it on every page.
 */
export class ChangelogPanel {
  /** The page. */
  readonly element: HTMLElement;
  /** How many versions are newer, for the button that opens the page. */
  readonly bubble = h('span', { class: 'changelog-bubble' });
  /** Offers the newest version, if it is not this one. */
  readonly update = h('div', { class: 'changelog-update' });
  private readonly checkButton = h(
    'button',
    { class: 'launcher-button', attrs: { type: 'button' } },
    icon('rotate'),
    'Check for Updates',
  );
  private readonly status = h('p', { class: 'changelog-status', attrs: { role: 'status' } });
  private readonly list = h('div', { class: 'changelog-list' });
  private isChecking = false;
  private lastCheck = -Infinity;
  private changelog: Changelog | null = null;
  private shown = '';

  constructor(private readonly updates: UpdatesBridge) {
    this.checkButton.addEventListener('click', () => void this.check());
    this.element = h(
      'main',
      { class: 'launcher-page changelog' },
      h(
        'header',
        { class: 'launcher-header' },
        h('h1', { text: "What's New" }),
        this.status,
        this.checkButton,
      ),
      this.list,
    );
    this.update.hidden = true;
    this.bubble.hidden = true;
  }

  /** Shows what is known, and looks for new versions if that was a while ago. */
  async refresh(): Promise<void> {
    if (performance.now() - this.lastCheck < CHECK_INTERVAL) return;
    this.lastCheck = performance.now();
    if (!this.changelog) {
      try {
        this.show(await this.updates.read());
      } catch (error) {
        console.error(error); // the check can still work
      }
    }
    await this.check();
  }

  private async check(): Promise<void> {
    if (this.isChecking) return;
    this.isChecking = true;
    this.checkButton.disabled = true;
    this.lastCheck = performance.now();
    this.showStatus('Checking for updates…');
    try {
      this.show(await this.updates.check());
      this.showStatus(this.summary());
    } catch (error) {
      this.showStatus(`Could not check for updates. ${reasonOf(error)}`, true);
    } finally {
      this.isChecking = false;
      this.checkButton.disabled = false;
    }
  }

  private summary(): string {
    if (!this.changelog) return '';
    const { current, releases } = this.changelog;
    if (releases.length === 0) return `Easel ${current}. There are no releases yet.`;
    if (newerReleases(this.changelog).length > 0) return `You have Easel ${current}.`;
    return `Easel ${current} is up to date.`;
  }

  private showStatus(text: string, isProblem = false): void {
    this.status.textContent = text;
    this.status.classList.toggle('problem', isProblem);
  }

  private show(changelog: Changelog): void {
    this.changelog = changelog;
    // Keep the releases if they are the same, with what the user opened.
    const next = JSON.stringify(changelog);
    if (next === this.shown) return;
    this.shown = next;

    const { current, releases, downloads } = changelog;
    const newer = newerReleases(changelog);
    const [newest] = newer;
    this.update.hidden = !newest;
    if (newest) {
      const attrs = { href: downloads, target: '_blank', rel: 'noreferrer' };
      this.update.replaceChildren(
        h('strong', { text: `Easel ${newest.version}` }),
        h('span', { text: `You have ${current}` }),
        h('a', { class: 'changelog-download', text: 'Download', title: downloads, attrs }),
      );
    }
    this.bubble.textContent = String(newer.length);
    this.bubble.title = newer.length === 1 ? '1 new version' : `${newer.length} new versions`;
    this.bubble.hidden = newer.length === 0;
    this.list.replaceChildren(
      ...releases.map((release, i) =>
        releaseNotes(release, {
          isNew: newer.includes(release),
          mark: release.version === current && 'Installed',
          isOpen: newer.includes(release) || i === 0,
        }),
      ),
    );
  }
}
