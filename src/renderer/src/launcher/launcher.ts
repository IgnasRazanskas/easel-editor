import type { ProjectsBridge } from '../../../shared/ipc';
import type { RecentProject } from '../../../shared/project';
import { h } from '../ui/dom';
import logo from '../assets/logo.png';
import { icon, type IconName } from '../ui/icons';
import './launcher.css';
import { timeAgo } from './time-ago';

/** What the first window shows: every project added to the editor, most recently opened first. */
export class Launcher {
  readonly element: HTMLElement;
  private readonly list = h('ul', { class: 'project-list', attrs: { 'aria-label': 'Projects' } });
  private readonly emptyText = h('p', {
    class: 'launcher-empty',
    text: 'No projects yet. Create a new one, or open a Vite + PlayCanvas project you already have.',
  });
  private times: { element: HTMLElement; lastOpened: number }[] = [];
  private shown = '';

  /** @param openSettings Opens the Settings window. Without it, there is no Settings button. */
  constructor(
    private readonly projects: ProjectsBridge,
    openSettings?: () => void,
  ) {
    const create = button('New Project', () => void projects.create());
    create.classList.add('primary');
    this.element = h(
      'main',
      { class: 'launcher' },
      h(
        'header',
        { class: 'launcher-header' },
        h('img', { class: 'launcher-logo', attrs: { src: logo, alt: 'Easel' } }),
        h('h1', { text: 'Projects' }),
        openSettings && button('Settings…', openSettings),
        button('Open Project…', () => void projects.choose()),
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
  }

  private row({ path, name, lastOpened, missing }: RecentProject): HTMLElement {
    const time = h('span', {
      class: 'project-time',
      title: `Last opened ${new Date(lastOpened).toLocaleString()}`,
    });
    this.times.push({ element: time, lastOpened });

    const open = h(
      'button',
      { class: 'project-open', title: path, attrs: { type: 'button' } },
      h('span', { class: 'project-name', text: name }),
      h('span', { class: 'project-path', text: path }),
      missing ? h('span', { class: 'project-missing', text: 'Folder not found' }) : null,
    );
    open.disabled = missing;
    open.addEventListener('click', () => void this.projects.open(path));

    const showFolder = iconButton('folder', showFolderLabel(), name);
    showFolder.disabled = missing;
    showFolder.addEventListener('click', () => void this.projects.showFolder(path));

    const remove = iconButton('close', 'Remove from list (keeps the files)', name);
    remove.addEventListener('click', () => {
      void this.projects.remove(path).then(() => this.refresh());
    });

    const rowClass = missing ? 'project-row missing' : 'project-row';
    return h('li', { class: rowClass }, open, time, showFolder, remove);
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
  root.append(launcher.element);
  window.addEventListener('focus', () => void launcher.refresh());
  void launcher.refresh();
}

function button(text: string, action: () => void): HTMLButtonElement {
  const element = h('button', { class: 'launcher-button', text, attrs: { type: 'button' } });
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
