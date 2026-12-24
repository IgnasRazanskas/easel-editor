import type { PackagesBridge } from '../../../shared/ipc';
import {
  packageTitle,
  packageUpdate,
  suggestedVersion,
  type CatalogPackage,
  type LocalPackage,
  type OnlinePackage,
  type PackageAction,
  type PackageChange,
  type PackageVersion,
} from '../../../shared/packages';
import { h } from './dom';
import { icon } from './icons';
import { packageScreenshots, packageThumbnail } from './package-images';
import { rows, type Row } from './project-details';
import { reasonOf } from './reason-of';
import { button, field } from './settings-dialog';

/** How long the versions of online packages are used before they are looked up again. */
const CHECK_INTERVAL = 60 * 60_000;

const TRUST = 'Only add packages you trust: their scripts run in your game and in Play.';

/** The ways to add a package, each with a form that takes the place of the details. */
type AddForm = 'add-url' | 'register' | 'create';

/**
 * Shows the packages of the project, of this computer and of repositories on the left, and what is
 * known of the chosen one on the right.
 */
export class PackageManager {
  readonly button = button('Packages', () => this.open());
  private readonly search = h('input', {
    attrs: { type: 'search', 'aria-label': 'Search packages', placeholder: 'Search' },
  });
  private readonly list = h('nav', { attrs: { 'aria-label': 'Packages' } });
  private readonly details = h('section', {
    class: 'package-details',
    attrs: { 'aria-label': 'Package details' },
  });
  private readonly issue = h('span', { attrs: { role: 'alert' } });
  private readonly status = h('span', { attrs: { role: 'status' } });
  private readonly dialog = h('dialog', {
    class: 'game-settings package-manager',
    attrs: { 'aria-label': 'Package Manager' },
  });
  private items: readonly CatalogPackage[] = [];
  /** The name of the package on the right. */
  private selected: string | null = null;
  private form: AddForm | 'offer' | null = null;
  /** The version that was chosen for the package on the right, if any. */
  private version: string | null = null;
  private missing = new Set<string>();
  private busy = false;
  private checking = false;
  private refreshes = 0;

  /** @param beforeChange Rejects with a message for the user if this is no time for the change. */
  constructor(
    private readonly bridge: PackagesBridge,
    private readonly beforeChange: (action: PackageAction, name: string) => Promise<void>,
  ) {
    this.button.className = 'space-button';
    this.button.title = 'Open Package Manager';
    this.search.addEventListener('input', () => this.renderList());
    this.dialog.append(
      h('h2', { text: 'Package Manager' }),
      h(
        'div',
        { class: 'package-toolbar' },
        this.search,
        button('Add from Git…', () => this.openForm('add-url')),
        button('Add from Folder…', () => this.openForm('register')),
        button('New Package…', () => this.openForm('create')),
        button('Check for Updates', () => void this.checkAll()),
      ),
      h('div', { class: 'package-main' }, this.list, this.details),
      h(
        'footer',
        {},
        this.issue,
        this.status,
        button('Close', () => this.dialog.close()),
      ),
    );
    this.dialog.addEventListener('close', () => this.dialog.remove());
  }

  /** Takes over the packages of the project. Opens by itself for one that just went missing. */
  update(links: readonly LocalPackage[]): void {
    const missing = links.filter((item) => !item.available).map((item) => item.name);
    const added = missing.find((name) => !this.missing.has(name));
    this.missing = new Set(missing);
    const count = missing.length;
    this.button.textContent = count ? `Packages · ${count} missing` : 'Packages';
    this.button.classList.toggle('missing', count > 0);
    if (added !== undefined) this.open(added);
    else if (this.dialog.open && !this.busy) void this.refresh();
  }

  /** @param name The package to show, or else the one that was shown last. */
  open(name?: string): void {
    if (name !== undefined) this.select(name);
    if (!this.dialog.open) {
      this.form = null;
      this.search.value = '';
      this.report('');
      document.body.append(this.dialog);
      this.dialog.showModal();
    }
    void this.refresh().then(() => this.checkOutdated());
  }

  /** Asks whether to add the package from this repository, which was dragged from the website. */
  offer(url: string): void {
    if (this.busy) return;
    this.open();
    this.form = 'offer';
    this.report('');
    this.renderList();
    const add = button('Add to This Project', () => void this.install(url));
    add.className = 'primary';
    const content = h(
      'div',
      { class: 'package-form' },
      h('h3', { text: 'Add this package?' }),
      h('p', {}, webLink(url)),
      h('p', { text: 'Downloads its newest version and links it to this project.' }),
      h(
        'div',
        { class: 'package-actions' },
        add,
        button('Cancel', () => this.closeForm()),
      ),
      h('p', { text: TRUST }),
    );
    this.details.replaceChildren(content);
    add.focus();
  }

  /** Adds, downloads and imports a package, as far as that was not done before. */
  private async install(url: string): Promise<void> {
    await this.refresh();
    const isIt = ({ online }: CatalogPackage): boolean =>
      online?.url.toLowerCase() === url.toLowerCase();
    let item = this.items.find(isIt);
    if (!item) {
      if (!(await this.change({ action: 'add-url', url, name: '' }))) {
        // Its name can be taken, so let the user choose another.
        const { textContent } = this.issue;
        this.openForm('add-url', url);
        return this.report('', textContent);
      }
      item = this.items.find(isIt);
    }
    if (!item) return;
    const { name, linked, available, usedVersion } = item;
    this.select(name);
    if (!available) {
      const version = usedVersion ?? null;
      if (!(await this.change({ action: 'download', name, version }))) return;
    }
    if (!linked) return void (await this.change({ action: 'add', name }));
    this.renderList();
    this.renderDetails();
    if (available) this.report(`"${name}" is in this project already.`);
  }

  private async refresh(): Promise<void> {
    const refresh = ++this.refreshes;
    try {
      const items = await this.bridge.list();
      if (refresh !== this.refreshes) return; // a newer one is on its way
      this.items = [...items].sort((a, b) => packageTitle(a).localeCompare(packageTitle(b)));
      if (!this.items.some((item) => item.name === this.selected)) {
        this.selected = groups(this.items)[0]?.items[0]?.name ?? null;
        this.version = null;
      }
      this.renderList();
      if (this.form === null) this.renderDetails();
    } catch (error) {
      this.report('', reasonOf(error));
    }
  }

  private select(name: string): void {
    this.selected = name;
    this.version = null;
    this.form = null;
  }

  private report(status: string, issue = ''): void {
    this.status.textContent = status;
    this.issue.textContent = issue;
  }

  // --- The list ---------------------------------------------------------------------------------

  private renderList(): void {
    const hadFocus = this.list.contains(document.activeElement);
    const words = this.search.value.trim().toLowerCase();
    const found = this.items.filter((item) =>
      [packageTitle(item), item.name, ...(item.info?.keywords ?? [])].some((text) =>
        text.toLowerCase().includes(words),
      ),
    );
    const sections = groups(found).map(({ label, items }) => {
      const packages = items.map((item) => this.row(item));
      const heading = h('h3', { text: label });
      return h('section', { attrs: { 'aria-label': label } }, heading, ...packages);
    });
    const empty = this.items.length > 0 ? 'Nothing found.' : 'No packages yet.';
    this.list.replaceChildren(...(sections.length > 0 ? sections : [h('p', { text: empty })]));
    if (hadFocus) this.list.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
  }

  private row(item: CatalogPackage): HTMLElement {
    const { online, available, linked, info } = item;
    const update = online && packageUpdate(online);
    const isMissing = !available && (linked || !online);
    const state = isMissing
      ? missingText(item)
      : update
        ? `Update to ${versionLabel(update)}`
        : (online?.downloaded?.name ?? info?.version ?? '');
    const row = button('', () => {
      this.select(item.name);
      this.renderList();
      this.renderDetails();
    });
    row.append(
      packageThumbnail(item) ?? icon('prefab'),
      h(
        'span',
        {},
        h('strong', { text: packageTitle(item) }),
        h('span', { class: isMissing ? 'missing' : update ? 'update' : 'dim', text: state }),
      ),
    );
    const isShown = this.form === null && item.name === this.selected;
    row.setAttribute('aria-pressed', String(isShown));
    return row;
  }

  // --- The chosen package -----------------------------------------------------------------------

  private renderDetails(): void {
    const item = this.items.find(({ name }) => name === this.selected);
    if (!item) {
      const text = 'Add a package from a Git repository or a folder, or create a new one.';
      this.details.replaceChildren(h('p', { text }));
      return;
    }
    const { name, info, online } = item;
    this.details.replaceChildren(
      h(
        'header',
        {},
        packageThumbnail(item),
        h('div', {}, h('h3', { text: packageTitle(item) }), h('p', { text: info?.author ?? name })),
      ),
      ...(info?.description
        ? [h('p', { class: 'package-description', text: info.description })]
        : []),
      packageScreenshots(item) ?? '',
      ...(online ? [this.versionActions(item, online)] : []),
      h('div', { class: 'package-actions' }, ...this.actions(item)),
      ...this.versionNotice(item),
      rows(aboutPackage(item)),
    );
  }

  /** Tells that another project got a version that this project was not used with yet. */
  private versionNotice({ name, linked, online, usedVersion }: CatalogPackage): HTMLElement[] {
    const current = online?.downloaded?.name;
    if (!linked || !current || !usedVersion || usedVersion === current) return [];
    const text = `This project was last used with ${usedVersion}. This computer has ${current}.`;
    const keep = button(`Use ${current}`, () => void this.change({ action: 'add', name }));
    keep.title = 'Remember this version in the project';
    return [h('div', { class: 'package-actions' }, h('p', { class: 'missing', text }), keep)];
  }

  /** Chooses a version of an online package, and downloads it. */
  private versionActions(item: CatalogPackage, online: OnlinePackage): HTMLElement {
    const { name, usedVersion } = item;
    const { versions, downloaded } = online;
    const update = packageUpdate(online);
    const isListed = (version: string | null | undefined): version is string =>
      versions.some((v) => v.name === version);
    const preferred = downloaded
      ? [update?.name, downloaded.name]
      : [usedVersion, suggestedVersion(versions)?.name];
    const chosen = [this.version, ...preferred].find(isListed) ?? usedVersion ?? null;

    const select = h('select', { attrs: { 'aria-label': 'Version' } });
    const download = button(
      '',
      () => void this.change({ action: 'download', name, version: select.value || chosen }),
    );
    for (const version of versions) {
      const notes = [formatDate(version.date)];
      if (version.branch) notes.push('latest changes');
      if (version.name === downloaded?.name) notes.push('downloaded');
      select.add(new Option(`${version.name} (${notes.join(', ')})`, version.name));
    }
    if (chosen !== null && isListed(chosen)) select.value = chosen;
    const label = (): void => {
      const version = select.value || chosen;
      download.textContent =
        downloaded === null
          ? 'Download'
          : version === update?.name
            ? 'Update'
            : version === downloaded.name
              ? 'Download Again'
              : 'Download';
      const isNews = version !== downloaded?.name || version === update?.name;
      download.classList.toggle('primary', downloaded ? isNews : !item.available);
    };
    select.addEventListener('change', () => {
      this.version = select.value;
      label();
    });
    label();
    download.title = item.available
      ? 'Replaces the package on this computer for every project. Downloaded files it replaces go to the trash.'
      : 'Download it to this computer, for every project';
    // A project can name a version that was not looked up yet.
    const only = versions.length === 0 && chosen !== null && h('span', { text: chosen });
    return h('div', { class: 'package-actions' }, versions.length > 0 && select, only, download);
  }

  private actions(item: CatalogPackage): HTMLElement[] {
    const { name, linked, available, online } = item;
    const action = (
      text: string,
      tip: string,
      change: PackageChange,
      isPrimary = false,
    ): HTMLElement => {
      const control = button(text, () => void this.change(change));
      control.title = tip;
      if (isPrimary) control.className = 'primary';
      return control;
    };
    const actions: HTMLElement[] = [];
    if (linked) {
      const tip = 'Remove this link and keep the files of the package';
      actions.push(action('Remove', tip, { action: 'remove', name }));
    } else if (available) {
      actions.push(action('Import', 'Link to this project', { action: 'add', name }, true));
    }
    // Downloads are where Easel put them. An online package can also be a clone of the user's own.
    if (!online || (!online.downloaded && (linked || available))) {
      const tip = `Choose the folder of "${name}" for all projects`;
      actions.push(action('Locate…', tip, { action: 'locate', name }, !available && !online));
    }
    if (item.editor?.allowed) {
      const tip = 'Take away what the package adds to Easel. It still works in games';
      actions.push(action('Turn Off in Editor', tip, { action: 'block-editor', name }));
    } else if (item.editor) {
      const tip = 'Let the package add panels, tools and commands to Easel';
      actions.push(action('Allow in Editor…', tip, { action: 'ask-editor', name }));
    }
    // The next version of a download would replace what is written to it.
    if (available && !online?.downloaded) {
      const tip = item.editor
        ? 'Write editor/easel.d.ts again, as this version of Easel has it'
        : 'Write a first editor/index.js, with which the package can extend Easel';
      const text = item.editor ? 'Update Types' : 'Add Editor Code';
      actions.push(action(text, tip, { action: 'add-editor', name }));
    }
    if (online) {
      const tip = 'Look for new versions in the repository';
      actions.push(action('Check for Updates', tip, { action: 'check', names: [name] }));
    }
    if (!linked) {
      const tip = online
        ? 'Take it off this list and move what was downloaded to the trash'
        : 'Take it off this list and keep its files';
      actions.push(action(online ? 'Delete' : 'Unregister', tip, { action: 'unregister', name }));
    }
    return actions;
  }

  // --- Adding packages --------------------------------------------------------------------------

  private openForm(form: AddForm, address = ''): void {
    this.form = form;
    this.report('');
    this.renderList();
    const input = (label: string, placeholder: string): HTMLInputElement =>
      h('input', { attrs: { 'aria-label': label, placeholder, spellcheck: 'false' } });
    const url = input('Repository address', 'https://github.com/name/repository');
    url.value = address;
    const isNew = form === 'create';
    const name = input('Package name', isNew ? 'tween' : 'Optional');
    const { title, text, submit } = FORMS[form];
    const add = button(submit, () => {
      const typed = name.value.trim();
      if (form === 'add-url') {
        void this.change({ action: form, url: url.value.trim(), name: typed });
      } else if (isNew && !typed) {
        this.report('', 'Enter a package name first.');
        name.focus();
      } else void this.change({ action: form, name: typed });
    });
    add.className = 'primary';
    const cancel = button('Cancel', () => this.closeForm());
    const isGit = form === 'add-url';
    const fields = [...(isGit ? [field('Address', url)] : []), field('Package name', name)];
    const content = h(
      'div',
      { class: 'package-form' },
      h('h3', { text: title }),
      h('p', { text }),
      ...fields,
      h('p', {
        text: isNew
          ? 'Code imports the package by this name.'
          : 'Code imports the package by this name. Without one, the package gets the name in its package.json.',
      }),
      h('div', { class: 'package-actions' }, add, cancel),
      !isNew && h('p', { text: TRUST }),
    );
    content.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement)) return;
      e.preventDefault();
      add.click();
    });
    this.details.replaceChildren(content);
    (isGit && !address ? url : name).focus();
  }

  private closeForm(): void {
    this.form = null;
    this.report('');
    this.renderList();
    this.renderDetails();
  }

  // --- Changes ----------------------------------------------------------------------------------

  /** @returns Whether it was done. */
  private async change(change: PackageChange): Promise<boolean> {
    if (this.busy) return false;
    const { action } = change;
    this.report(PROGRESS[action] ?? '');
    this.busy = this.dialog.inert = true;
    try {
      const target = 'name' in change ? change.name : '';
      await this.beforeChange(action, target);
      const result = await this.bridge.change(change);
      if (!result) {
        this.report('');
        return false;
      }
      if (action !== 'check' && action !== 'unregister') this.select(result.name);
      await this.refresh();
      const updates = this.items.filter(({ online }) => online && packageUpdate(online)).length;
      const item = this.items.find(({ name }) => name === result.name);
      if (result.warning) this.report('', result.warning);
      else this.report(DONE[action](result.name, updates, item));
      return true;
    } catch (error) {
      await this.refresh(); // some of it can have been done
      this.report('', reasonOf(error));
      return false;
    } finally {
      this.busy = this.dialog.inert = false;
    }
  }

  private async checkAll(): Promise<void> {
    const names = this.items.filter(({ online }) => online).map(({ name }) => name);
    if (names.length > 0) await this.change({ action: 'check', names });
    else this.report('There are no online packages.');
  }

  /**
   * Looks for updates in the background, if that is a while ago. Only for packages the user listed:
   * the address of others comes from the project, which can be from anyone.
   */
  private async checkOutdated(): Promise<void> {
    const isOutdated = ({ online }: CatalogPackage): boolean =>
      !!online?.checked && Date.now() - Date.parse(online.checked) > CHECK_INTERVAL;
    const names = this.items.filter(isOutdated).map(({ name }) => name);
    if (names.length === 0 || this.checking) return;
    this.checking = true;
    try {
      await this.bridge.change({ action: 'check', names });
    } catch (error) {
      if (!this.busy) this.report(`Could not check for updates. ${reasonOf(error)}`);
    } finally {
      this.checking = false;
    }
    if (this.dialog.open && !this.busy) await this.refresh();
  }
}

const FORMS: Readonly<Record<AddForm, { title: string; text: string; submit: string }>> = {
  'add-url': {
    title: 'Add from Git',
    text: 'Enter the address of the repository of a package, for example on GitHub. You choose the version to download next.',
    submit: 'Add',
  },
  register: {
    title: 'Add from Folder',
    text: 'Choose a folder with index.js, scripts/, assets/ or editor/. Its files stay where they are, and changes to them affect every project that uses the package.',
    submit: 'Choose Folder…',
  },
  create: {
    title: 'New Package',
    text: 'Creates a folder with index.js, scripts/, assets/ and a package.json that describes the package.',
    submit: 'Create Package…',
  },
};

const PROGRESS: Partial<Record<PackageAction, string>> = {
  'add-url': 'Looking for the package…',
  check: 'Checking for updates…',
  download: 'Downloading…',
};

type DoneText = (name: string, updates: number, item: CatalogPackage | undefined) => string;

const DONE: Readonly<Record<PackageAction, DoneText>> = {
  create: (name) => `Created "${name}". Choose Import to use it here.`,
  register: (name) => `Added "${name}". Choose Import to use it here.`,
  locate: (name) => `Updated the folder of "${name}" for all projects.`,
  add: (name) => `Imported "${name}" into this project.`,
  remove: (name) => `Removed "${name}" from this project. Its files are unchanged.`,
  'ask-editor': (name, _updates, item) =>
    item?.editor?.allowed
      ? `"${name}" can extend the editor.`
      : `"${name}" cannot extend the editor. It still works in games.`,
  'block-editor': (name) => `"${name}" does not extend the editor anymore.`,
  'add-editor': () => 'Wrote the editor/ folder of the package. Import the package to run it.',
  unregister: (name) => `Took "${name}" off the list.`,
  'add-url': (name) => `Added "${name}". Choose a version and download it.`,
  check: (_name, updates) =>
    updates === 0
      ? 'No updates for what is downloaded.'
      : `${updates} ${updates === 1 ? 'package has an update' : 'packages have updates'}.`,
  download: (name) => `Downloaded "${name}".`,
};

/** The packages in the groups of the list, without the groups that are empty. */
function groups(
  items: readonly CatalogPackage[],
): { label: string; items: readonly CatalogPackage[] }[] {
  const isHere = ({ available, online }: CatalogPackage): boolean => available || !online;
  const all = [
    { label: 'In this project', items: items.filter((item) => item.linked) },
    { label: 'On this computer', items: items.filter((item) => !item.linked && isHere(item)) },
    { label: 'Not downloaded', items: items.filter((item) => !item.linked && !isHere(item)) },
  ];
  return all.filter((group) => group.items.length > 0);
}

function missingText({ online }: CatalogPackage): string {
  return online ? 'Not downloaded' : 'Missing folder';
}

function versionLabel({ name, commit, branch }: PackageVersion): string {
  return branch ? `${name} at ${commit.slice(0, 7)}` : name;
}

function aboutPackage(item: CatalogPackage): Row[] {
  const { name, folder, available, linked, online, info, modified } = item;
  const downloaded = online?.downloaded;
  const without = online ? 'No' : missingText(item);
  const state = available ? 'Uses a folder of your own' : without;
  const list: Row[] = [
    ['Name in code', name],
    ['In this project', linked ? 'Yes' : 'No'],
    ['Downloaded', downloaded ? 'Yes' : state],
  ];
  const version = downloaded ? versionLabel(downloaded) : info?.version;
  if (version) list.push(['Version', version]);
  if (info?.author) list.push(['Author', info.author]);
  if (info?.license) list.push(['License', info.license]);
  if (info?.keywords) {
    const words = info.keywords.map((text) => h('span', { text }));
    list.push(['Keywords', h('div', { class: 'package-keywords' }, ...words)]);
  }
  if (info?.homepage) list.push(['Website', webLink(info.homepage)]);
  if (item.extendsEditor) {
    const allowed = item.editor?.allowed;
    const state = allowed === false ? 'Yes, but it is turned off' : 'Yes, if you allow it';
    list.push(['Extends the editor', allowed ? 'Yes' : state]);
  }
  if (online) {
    const latest = suggestedVersion(online.versions);
    const update = packageUpdate(online);
    list.push([
      'Last update',
      latest ? `${formatDate(latest.date)} (${versionLabel(latest)})` : 'Not looked up yet',
    ]);
    if (downloaded) {
      list.push(['Update available', update ? versionLabel(update) : 'No']);
    }
    if (online.checked) list.push(['Last checked', formatDate(online.checked, true)]);
    list.push(['Source', webLink(online.url)]);
  } else {
    if (modified) list.push(['Last update', formatDate(modified, true)]);
    list.push(['Source', 'Folder on this computer']);
  }
  if (folder) list.push(['Folder', folder, folder]);
  return list;
}

/** Opens in the browser. */
function webLink(url: string): HTMLElement {
  return h('a', { text: url, attrs: { href: url, target: '_blank' } });
}

function formatDate(date: string | number, withTime = false): string {
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return 'Unknown';
  const time = withTime ? ({ timeStyle: 'short' } as const) : {};
  return parsed.toLocaleString(undefined, { dateStyle: 'medium', ...time });
}
