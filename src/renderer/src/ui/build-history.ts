import type { StoredBuild } from '../../../shared/build';
import type { BuildBridge } from '../../../shared/ipc';
import { timeAgo } from '../launcher/time-ago';
import { h } from './dom';
import { icon, type IconName } from './icons';
import { formatSize } from './project-details';
import { reasonOf } from './reason-of';
import { askToConfirm } from './settings-dialog';

/** The History tab of Build Game: the builds that the project keeps, the newest first. */
export class BuildHistory {
  readonly element: HTMLElement;
  private readonly list = h('div');
  private readonly issueText = h('p', { attrs: { role: 'alert' } });
  private readonly issue = h('div', { class: 'build-issue' }, icon('warning'), this.issueText);

  /**
   * @param iconOf Gives the icon of a step of a package, also of one that is gone.
   * @param changed Called after a build was added or deleted.
   */
  constructor(
    private readonly bridge: Pick<BuildBridge, 'showStored' | 'removeStored'>,
    private builds: readonly StoredBuild[],
    private readonly iconOf: (step: string) => SVGElement,
    private readonly changed: () => void,
  ) {
    this.element = h('div', { class: 'build-history' }, this.issue, this.list);
    this.showIssue('');
    this.render();
  }

  private showIssue(text: string): void {
    this.issueText.textContent = text;
    this.issue.hidden = text === '';
  }

  get versions(): string[] {
    return this.builds.map(({ version }) => version);
  }

  /** Adds a build, in place of one with the same version. */
  add(build: StoredBuild): void {
    this.set([build, ...this.builds.filter(({ version }) => version !== build.version)]);
  }

  /** Shows again how long ago the builds were made. */
  render(): void {
    if (this.builds.length === 0) {
      this.list.replaceChildren(
        h(
          'div',
          { class: 'build-history-empty' },
          icon('history'),
          h('strong', { text: 'No builds yet' }),
          h('p', { text: 'Every build is kept here, so you can try it again later.' }),
        ),
      );
      return;
    }
    const count = this.builds.length === 1 ? '1 build' : `${this.builds.length} builds`;
    const bytes = this.builds.reduce((sum, build) => sum + sizeOf(build), 0);
    this.list.replaceChildren(
      h('p', { class: 'build-history-total', text: `${count}, ${formatSize(bytes)}` }),
      h('ul', {}, ...this.builds.map((build) => this.row(build))),
    );
  }

  private set(builds: readonly StoredBuild[]): void {
    this.builds = builds;
    this.render();
    this.changed();
  }

  private row(build: StoredBuild): HTMLElement {
    const { version, date, game, server, steps, scenes, startScene } = build;
    const files = game?.files === 1 ? '1 file' : `${game?.files} files`;
    const made = new Date(date).toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    const details = [
      h('time', { text: timeAgo(date), title: made }),
      formatSize(sizeOf(build)),
      h('span', {
        text: scenes.length === 1 ? '1 scene' : `${scenes.length} scenes`,
        title: scenes
          .map((scene) => (scene === startScene ? `${scene} (start)` : scene))
          .join('\n'),
      }),
      !build.minified && 'not minified',
    ].filter((detail) => detail !== false);
    return h(
      'li',
      {},
      h(
        'div',
        { class: 'build-history-text' },
        h('strong', { text: version }),
        h('p', {}, ...details.flatMap((detail, i) => (i === 0 ? [detail] : [' · ', detail]))),
      ),
      h(
        'span',
        { class: 'build-parts' },
        part(
          icon('globalSpace'),
          game && `Web build: ${files}, ${formatSize(game.bytes)}`,
          'No web build',
        ),
        part(
          icon('server'),
          server && `Server for ${server.systems.join(', ')}: ${formatSize(server.bytes)}`,
          'No server',
        ),
        ...steps.map(({ key, title, files, bytes, details }) => {
          const about = details || (files === 1 ? '1 file' : `${files} files`);
          return part(this.iconOf(key), `${title}: ${about}, ${formatSize(bytes)}`, '');
        }),
      ),
      this.action('reveal', `Show ${version} in Folder`, () => this.bridge.showStored(version)),
      this.action('trash', `Delete ${version}`, () => this.delete(build)),
    );
  }

  private action(name: IconName, label: string, run: () => Promise<void>): HTMLButtonElement {
    const control = h(
      'button',
      { class: 'build-action', title: label, attrs: { type: 'button', 'aria-label': label } },
      icon(name),
    );
    control.addEventListener('click', () => {
      this.showIssue('');
      run().catch((error: unknown) => this.showIssue(reasonOf(error)));
    });
    return control;
  }

  private async delete(build: StoredBuild): Promise<void> {
    const { version, server, steps } = build;
    const parts = ['the game', server && 'its server', steps.length > 0 && 'what packages added'];
    const what = listed(parts.filter((name) => typeof name === 'string'));
    const isSure = await askToConfirm(
      this.element,
      `Delete build ${version}?`,
      `This deletes ${what} of this build, ${formatSize(sizeOf(build))}, for good. What you built into other folders stays.`,
      'Delete',
    );
    if (!isSure) return;
    await this.bridge.removeStored(version);
    this.set(this.builds.filter((other) => other.version !== version));
  }
}

function sizeOf({ game, server, steps }: StoredBuild): number {
  return [game, server, ...steps].reduce((sum, part) => sum + (part?.bytes ?? 0), 0);
}

/** `Windows and Linux`, or `macOS, Linux and Windows`. */
export function listed(names: readonly string[]): string {
  const last = names.at(-1) ?? '';
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${last}` : last;
}

/** An icon for something that a build can have, dimmed if it does not. */
function part(picture: SVGElement, details: string | null, missing: string): HTMLElement {
  const label = details ?? missing;
  return h(
    'span',
    {
      class: details === null ? 'missing-part' : '',
      title: label,
      attrs: { role: 'img', 'aria-label': label },
    },
    picture,
  );
}
