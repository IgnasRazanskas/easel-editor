import type { ProjectsBridge } from '../../../shared/ipc';
import type { RecentProject } from '../../../shared/project';
import { h } from '../ui/dom';
import logo from '../assets/logo.png';
import { icon, type IconName } from '../ui/icons';
import { ChangelogPanel } from './changelog';
import { askToDeleteProject } from './delete-project';
import './launcher.css';
import { timeAgo } from './time-ago';

/** Blue, violet, pink, orange, yellow, green and teal. */
const TILE_HUES = [217, 262, 330, 22, 45, 135, 180];

/** What the first window shows: every project added to the editor, most recently opened first. */
export class Launcher {
  readonly element: HTMLElement;
  private readonly list = h('ul', { class: 'project-list', attrs: { 'aria-label': 'Projects' } });
  private readonly count = h('span', { class: 'launcher-count' });
  private readonly emptyText = h(
    'div',
    { class: 'launcher-empty' },
    h('div', { class: 'launcher-empty-icon' }, icon('folder')),
    h('h2', { text: 'No projects yet' }),
    h('p', { text: 'Create a new one, or open a Vite + PlayCanvas project you already have.' }),
  );
  private times: { element: HTMLElement; lastOpened: number }[] = [];
  private shown = '';

  /** @param openSettings Opens the Settings window. Without it, there is no Settings button. */
  constructor(
    private readonly projects: ProjectsBridge,
    openSettings?: () => void,
  ) {
    const create = button('New Project', 'plus', () => void projects.create());
    create.classList.add('primary');
    const settings = openSettings && button('Settings…', 'sliders', openSettings);
    settings?.classList.add('quiet');
    this.element = h(
      'main',
      { class: 'launcher' },
      h(
        'header',
        { class: 'launcher-header' },
        h('img', { class: 'launcher-logo', attrs: { src: logo, alt: 'Easel' } }),
        h('div', { class: 'launcher-title' }, h('h1', { text: 'Projects' }), this.count),
        settings,
        button('Open Project…', 'folder', () => void projects.choose()),
        create,
      ),
      this.list,
      this.emptyText,
    );
  }

  /** Reads the list again: folders may be gone by now, and time has passed. */
  async refresh(): Promise<void> {
    const projects = await this.projects.list();
    // Keep the rows if they are the same, so a click that focuses the window is not lost.
    const next = JSON.stringify(projects);
    if (next !== this.shown) this.render(projects);
    this.shown = next;
    for (const time of this.times) time.element.textContent = timeAgo(time.lastOpened);
  }

  private render(projects: readonly RecentProject[]): void {
    this.times = [];
    this.list.replaceChildren(...projects.map((project) => this.row(project)));
    this.list.hidden = projects.length === 0;
    this.emptyText.hidden = projects.length > 0;
    this.count.textContent = String(projects.length);
    this.count.hidden = projects.length === 0;
  }

  private row(project: RecentProject): HTMLElement {
    const { path, name, lastOpened, missing, icon: image, easel } = project;
    const time = h('span', {
      class: 'project-time',
      title: `Last opened ${new Date(lastOpened).toLocaleString()}`,
    });
    this.times.push({ element: time, lastOpened });

    const open = h(
      'button',
      { class: 'project-open', title: path, attrs: { type: 'button' } },
      tile(name, path, missing, image),
      h(
        'span',
        { class: 'project-info' },
        h('span', { class: 'project-name', text: name }),
        h('span', { class: 'project-path', text: path }),
        missing ? h('span', { class: 'project-missing', text: 'Folder not found' }) : null,
      ),
    );
    open.disabled = missing;
    open.addEventListener('click', () => void this.projects.open(path));

    const version =
      easel &&
      h('span', {
        class: easel.isNewer ? 'project-easel newer' : 'project-easel',
        title: easel.isNewer
          ? 'Last used with a newer Easel than this one'
          : 'The newest Easel that this project was used with',
        text: `Easel ${easel.version}`,
      });

    const showFolder = iconButton('folder', showFolderLabel(), name);
    showFolder.disabled = missing;
    showFolder.addEventListener('click', () => void this.projects.showFolder(path));

    const deleteFiles = iconButton('trash', 'Delete project and its files', name);
    deleteFiles.classList.add('danger');
    deleteFiles.disabled = missing;
    deleteFiles.addEventListener('click', () => {
      void askToDeleteProject(project, () => this.projects.delete(path)).then(() => this.refresh());
    });

    const remove = iconButton('close', 'Remove from list (keeps the files)', name);
    remove.addEventListener('click', () => {
      void this.projects.remove(path).then(() => this.refresh());
    });

    const rowClass = missing ? 'project-row missing' : 'project-row';
    return h('li', { class: rowClass }, open, version, time, showFolder, deleteFiles, remove);
  }
}

/** Shows the launcher in the window. */
export function startLauncher(root: HTMLElement): void {
  const projects = window.easel?.projects;
  if (!projects) {
    root.append('The list of projects needs the desktop app.');
    return;
  }
  const settings = window.easel?.settings;
  const launcher = new Launcher(projects, settings && (() => void settings.open()));
  const updates = window.easel?.updates;
  const changelog = updates && new ChangelogPanel(updates);
  root.append(h('div', { class: 'launcher-window' }, changelog?.element, launcher.element));
  const refresh = (): void => {
    void launcher.refresh();
    void changelog?.refresh();
  };
  window.addEventListener('focus', refresh);
  refresh();
}

/**
 * The square beside a project: its app icon, or else its initial, in a colour that stays the same
 * for its folder, so it is found again at a glance. The letter is drawn by the style sheet, as it
 * is only decoration.
 */
function tile(name: string, path: string, missing: boolean, image?: string): HTMLElement {
  const element = h('span', { class: 'project-tile', attrs: { 'aria-hidden': 'true' } });
  if (missing) {
    element.appendChild(icon('warning'));
    return element;
  }
  if (image !== undefined) {
    element.classList.add('has-icon');
    element.appendChild(h('img', { attrs: { src: image, alt: '' } }));
    return element;
  }
  element.dataset['initial'] = ([...name.trim()][0] ?? '?').toUpperCase();
  let hash = 0;
  for (const char of path) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  element.style.setProperty('--hue', String(TILE_HUES[hash % TILE_HUES.length]));
  return element;
}

function button(text: string, name: IconName, action: () => void): HTMLButtonElement {
  const element = h('button', { class: 'launcher-button', attrs: { type: 'button' } });
  element.append(icon(name), text);
  element.addEventListener('click', action);
  return element;
}

/** A button without text. Screen readers also hear which project it is for. */
function iconButton(name: IconName, label: string, project: string): HTMLButtonElement {
  const element = h('button', {
    class: 'icon-button',
    title: label,
    attrs: { type: 'button', 'aria-label': `${label}: ${project}` },
  });
  element.appendChild(icon(name));
  return element;
}

function showFolderLabel(): string {
  if (navigator.userAgent.includes('Windows')) return 'Show in Explorer';
  return navigator.userAgent.includes('Mac') ? 'Show in Finder' : 'Show folder';
}
