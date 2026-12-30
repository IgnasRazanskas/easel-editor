import type { ProjectsBridge } from '../../../shared/ipc';
import type { RecentProject } from '../../../shared/project';
import { showContextMenu, type MenuEntry } from '../ui/context-menu';
import { h } from '../ui/dom';
import { icon, type IconName } from '../ui/icons';
import { openNewProject } from '../ui/new-project';
import { ChangelogPanel } from './changelog';
import { askToDeleteProject } from './delete-project';
import './launcher.css';
import { askToMoveProject } from './move-project';
import { sideBar, type LauncherPage } from './side-bar';
import { timeAgo } from './time-ago';

/** Blue, violet, pink, orange, yellow, green and teal. */
const TILE_HUES = [217, 262, 330, 22, 45, 135, 180];

/** The page of the first window with every project added to the editor, most recently opened first. */
export class Launcher {
  readonly element: HTMLElement;
  /** How many projects there are, for the button that opens the page. */
  readonly count = h('span', { class: 'launcher-count' });
  private readonly list = h('ul', { class: 'project-list', attrs: { 'aria-label': 'Projects' } });
  private readonly columns = h(
    'div',
    { class: 'project-columns', attrs: { 'aria-hidden': 'true' } },
    ...['Name', 'Last opened', 'Version'].map((text) => h('span', { text })),
  );
  private readonly searchInput = h('input', {
    attrs: {
      type: 'text',
      placeholder: 'Search projects',
      'aria-label': 'Search projects',
      autocomplete: 'off',
      spellcheck: 'false',
    },
  });
  private readonly search = h(
    'label',
    { class: 'launcher-search' },
    icon('search'),
    this.searchInput,
  );
  private readonly noMatch = h('p', {
    class: 'project-no-match',
    text: 'No project has this name.',
    attrs: { role: 'status' },
  });
  private readonly emptyText = h(
    'div',
    { class: 'launcher-empty' },
    h('div', { class: 'launcher-empty-icon' }, icon('folder')),
    h('h2', { text: 'No projects yet' }),
    h('p', { text: 'Create a new one, or open a Vite + PlayCanvas project you already have.' }),
  );
  private rows: { element: HTMLElement; name: string }[] = [];
  private times: { element: HTMLElement; lastOpened: number }[] = [];
  private shown = '';

  constructor(private readonly projects: ProjectsBridge) {
    const create = button('New Project', 'plus', () => void openNewProject(projects));
    create.classList.add('primary');
    this.searchInput.addEventListener('input', () => this.filter());
    this.searchInput.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      this.searchInput.value = '';
      this.filter();
    });
    this.element = h(
      'main',
      { class: 'launcher-page launcher' },
      h(
        'header',
        { class: 'launcher-header' },
        h('h1', { text: 'Projects' }),
        this.search,
        button('Open Project…', 'folder', () => void projects.choose()),
        create,
      ),
      this.columns,
      this.list,
      this.noMatch,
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
    this.rows = projects.map((project) => ({ element: this.row(project), name: project.name }));
    this.list.replaceChildren(...this.rows.map(({ element }) => element));
    const isEmpty = projects.length === 0;
    for (const element of [this.search, this.columns, this.list, this.count]) {
      element.hidden = isEmpty;
    }
    this.emptyText.hidden = !isEmpty;
    this.count.textContent = String(projects.length);
    if (isEmpty) this.searchInput.value = '';
    this.filter();
  }

  /** Shows only the projects with the searched text in their name. */
  private filter(): void {
    const text = this.searchInput.value.trim().toLowerCase();
    for (const { element, name } of this.rows) {
      element.hidden = !name.toLowerCase().includes(text);
    }
    this.noMatch.hidden =
      this.rows.length === 0 || this.rows.some(({ element }) => !element.hidden);
  }

  private row(project: RecentProject): HTMLElement {
    const { path, name, lastOpened, missing, easel } = project;
    const time = h('span', {
      class: missing ? 'project-missing' : 'project-time',
      title: `Last opened ${new Date(lastOpened).toLocaleString()}`,
    });
    if (missing) time.textContent = 'Folder not found';
    else this.times.push({ element: time, lastOpened });

    const open = h(
      'button',
      { class: 'project-open', title: path, attrs: { type: 'button' } },
      tile(project),
      h(
        'span',
        { class: 'project-info' },
        h('span', { class: 'project-name', text: name }),
        h('span', { class: 'project-path', text: path }),
      ),
    );
    open.disabled = missing;
    open.addEventListener('click', () => void this.projects.open(path));

    const version = h('span', { class: 'project-easel' });
    if (easel) {
      version.textContent = `Easel ${easel.version}`;
      version.classList.toggle('newer', easel.isNewer);
      version.title = easel.isNewer
        ? 'Last used with a newer Easel than this one'
        : 'The Easel that this project was last used with';
    }

    const more = iconButton('more', 'More actions', name);
    more.setAttribute('aria-haspopup', 'menu');
    more.addEventListener('click', () => {
      const { left, bottom } = more.getBoundingClientRect();
      showContextMenu(left, bottom + 2, this.menu(project));
    });

    const rowClass = missing ? 'project-row missing' : 'project-row';
    const row = h('li', { class: rowClass }, open, time, version, more);
    row.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      showContextMenu(event.clientX, event.clientY, this.menu(project));
    });
    return row;
  }

  /** What can be done with a project besides opening it. */
  private menu(project: RecentProject): MenuEntry[] {
    const { path, missing, isOpen: disabled = false } = project;
    const run = (action: () => Promise<void>) => (): void =>
      void action().finally(() => this.refresh());
    const remove = { label: 'Remove from list', action: run(() => this.projects.remove(path)) };
    if (missing) {
      return [{ label: 'Find folder…', action: run(() => this.projects.locate(path)) }, remove];
    }
    const move = async (): Promise<void> => {
      const to = await this.projects.chooseMove(path);
      if (to !== null) await askToMoveProject(project, to, () => this.projects.move(path, to));
    };
    const deleteFiles = (): Promise<void> =>
      askToDeleteProject(project, () => this.projects.delete(path));
    const note: MenuEntry = {
      label: 'Open in another Easel window',
      action: () => undefined,
      disabled: true,
      isNote: true,
    };
    return [
      ...(disabled ? [note, { separator: true } as const] : []),
      { label: showFolderLabel(), action: () => void this.projects.showFolder(path) },
      { label: 'Move project…', action: run(move), disabled },
      remove,
      { separator: true },
      { label: 'Delete project…', action: run(deleteFiles), disabled },
    ];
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
  const launcher = new Launcher(projects);
  const updates = window.easel?.updates;
  const changelog = updates && new ChangelogPanel(updates);
  const pages: LauncherPage[] = [
    { title: 'Projects', icon: 'gameObject', element: launcher.element, badge: launcher.count },
  ];
  if (changelog) {
    const { element, bubble: badge } = changelog;
    pages.push({ title: "What's New", icon: 'star', element, badge });
  }
  const openSettings = settings && ((): void => void settings.open());
  root.append(
    h(
      'div',
      { class: 'launcher-window' },
      sideBar(pages, openSettings, changelog?.update),
      ...pages.map(({ element }) => element),
    ),
  );
  const refresh = (): void => {
    void launcher.refresh();
    void changelog?.refresh();
  };
  window.addEventListener('focus', refresh);
  // A Mac has the menu bar here too.
  window.easel?.onMenuCommand(({ kind }) => {
    if (kind === 'new-project' && !document.querySelector('dialog[open]')) {
      void openNewProject(projects);
    }
  });
  refresh();
}

/**
 * What is beside a project: a picture of its scene, or else its app icon, or else its initial, in a
 * colour that stays the same for its folder, so it is found again at a glance. The letter is drawn by
 * the style sheet, as it is only decoration.
 */
function tile({ name, path, missing, icon: image, picture }: RecentProject): HTMLElement {
  const element = h('span', { class: 'project-tile', attrs: { 'aria-hidden': 'true' } });
  if (missing) {
    element.appendChild(icon('warning'));
    return element;
  }
  const src = picture ?? image;
  if (src !== undefined) {
    element.classList.add(picture === undefined ? 'has-icon' : 'has-picture');
    element.appendChild(h('img', { attrs: { src, alt: '' } }));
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
