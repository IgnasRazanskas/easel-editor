import type { UpdatesBridge } from '../../../shared/ipc';
import { newerReleases, type Changelog, type Release } from '../../../shared/updates';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import { renderMarkdown } from '../ui/markdown';
import { reasonOf } from '../ui/reason-of';
import './changelog.css';

/** In the local storage: `true` while the user has the changelog collapsed. */
const COLLAPSED_KEY = 'easel.changelog.collapsed';

/** How long after a check the window looks again when it gets the focus. */
const CHECK_INTERVAL = 60 * 60_000;

/**
 * The left side of the first window: what is new in each version of Easel, and whether there is one
 * to update to. The user can collapse it to a strip, which still shows the bubble for an update.
 */
export class ChangelogPanel {
  readonly element: HTMLElement;
  private readonly bubble = h('span', { class: 'changelog-bubble' });
  private readonly toggle = h(
    'button',
    { class: 'changelog-toggle', attrs: { type: 'button' } },
    icon('caret'),
    h('span', { class: 'changelog-title', text: 'Changelog' }),
    this.bubble,
  );
  private readonly checkButton = h('button', {
    class: 'icon-button changelog-check',
    title: 'Check for updates',
    attrs: { type: 'button', 'aria-label': 'Check for updates' },
  });
  private readonly status = h('p', { class: 'changelog-status', attrs: { role: 'status' } });
  private readonly update = h('div', { class: 'changelog-update' });
  private readonly list = h('div', { class: 'changelog-list' });
  private isCollapsed = readCollapsed();
  private isChecking = false;
  private lastCheck = -Infinity;
  private changelog: Changelog | null = null;
  private shown = '';

  constructor(private readonly updates: UpdatesBridge) {
    this.checkButton.append(icon('rotate'));
    this.checkButton.addEventListener('click', () => void this.check());
    this.toggle.addEventListener('click', () => {
      this.isCollapsed = !this.isCollapsed;
      saveCollapsed(this.isCollapsed);
      this.showToggle();
    });
    this.element = h(
      'aside',
      { class: 'changelog', attrs: { 'aria-label': 'Changelog' } },
      h('header', { class: 'changelog-header' }, this.toggle, this.checkButton),
      h('div', { class: 'changelog-content' }, this.status, this.update, this.list),
    );
    this.update.hidden = true;
    this.showToggle();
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
        h('strong', { text: `Easel ${newest.version} is available` }),
        h('a', { class: 'changelog-download', text: 'Download', title: downloads, attrs }),
      );
    }
    this.list.replaceChildren(
      ...releases.map((release, i) =>
        releaseElement(release, {
          isNew: newer.includes(release),
          isCurrent: release.version === current,
          isOpen: newer.includes(release) || i === 0,
        }),
      ),
    );
    this.showToggle();
  }

  /** The bubble says how many versions are newer, and the button what a click does. */
  private showToggle(): void {
    this.element.classList.toggle('collapsed', this.isCollapsed);
    const count = this.changelog ? newerReleases(this.changelog).length : 0;
    this.bubble.textContent = String(count);
    this.bubble.hidden = count === 0;
    const action = this.isCollapsed ? 'Show changelog' : 'Hide changelog';
    const news = count === 1 ? '1 new version' : `${count} new versions`;
    const label = count > 0 ? `${action} (${news})` : action;
    this.toggle.title = label;
    this.toggle.setAttribute('aria-label', label);
    this.toggle.setAttribute('aria-expanded', String(!this.isCollapsed));
  }
}

function releaseElement(
  { version, date, notes }: Release,
  { isNew, isCurrent, isOpen }: { isNew: boolean; isCurrent: boolean; isOpen: boolean },
): HTMLElement {
  const day = new Date(date);
  const details = h(
    'details',
    { class: 'changelog-release' },
    h(
      'summary',
      {},
      icon('caret'),
      h('span', { class: 'changelog-version', text: version }),
      isNew && h('span', { class: 'changelog-tag new', text: 'New' }),
      isCurrent && h('span', { class: 'changelog-tag', text: 'Installed' }),
      h('time', {
        text: day.toLocaleDateString(undefined, { dateStyle: 'medium' }),
        title: day.toLocaleString(),
        attrs: { datetime: date },
      }),
    ),
    // The notes only link to the web, so there are no files to open.
    h('div', { class: 'changelog-notes' }, ...renderMarkdown(notes, () => undefined)),
  );
  details.open = isOpen;
  return details;
}

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === 'true';
  } catch {
    return false;
  }
}

function saveCollapsed(isCollapsed: boolean): void {
  try {
    localStorage.setItem(COLLAPSED_KEY, String(isCollapsed));
  } catch (error) {
    console.error('The state of the changelog could not be saved', error);
  }
}
