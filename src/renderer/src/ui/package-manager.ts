import { FORMER_PARTS } from '../../../shared/former-parts';
import type { PackagesBridge } from '../../../shared/ipc';
import {
  compareVersions,
  describeNeed,
  packageTitle,
  packageUpdate,
  suggestedVersion,
  describeUse,
  type CatalogPackage,
  type LocalPackage,
  type OnlinePackage,
  type PackageAction,
  type PackageChange,
  type PackageEditorCode,
  type PackageUse,
  type PackageVersion,
} from '../../../shared/packages';
import { h } from './dom';
import { icon } from './icons';
import { loadingNote } from './loading-note';
import { packageChangelog } from './package-changelog';
import { packageScreenshots, packageThumbnail } from './package-images';
import { rows, type Row } from './project-details';
import { reasonOf } from './reason-of';
import { button, closeButton, field } from './settings-dialog';

/** How long the versions of online packages are used before they are looked up again. */
const CHECK_INTERVAL = 60 * 60_000;

const TRUST = 'Only add packages you trust: their scripts run in your game and in Play.';

/** Why the user is asked about a package that they did not choose. */
export interface PackageOffer {
  title: string;
  text: string;
}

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
  private readonly main = h('div', { class: 'package-main' }, this.list, this.details);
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
  /** What the details were made of. Empty if something else is there. */
  private shown = '';
  /** Tells whoever offered a package how that went. */
  private answerOffer: (isAdded: boolean) => void = () => undefined;

  /** @param beforeChange Rejects with a message for the user if this is no time for the change. */
  constructor(
    private readonly bridge: PackagesBridge,
    private readonly beforeChange: (action: PackageAction) => Promise<void>,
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
        button('Remove Unused Versions…', () => void this.change({ action: 'clean' })),
      ),
      this.main,
      h('footer', {}, this.issue, this.status),
      closeButton(() => this.dialog.close()),
    );
    this.dialog.addEventListener('close', () => {
      if (this.dialog.open) return; // the event comes a moment later, and it was opened again since
      this.dialog.remove();
      this.answerOffer(false);
    });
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

  /**
   * Asks whether to add the package from this repository, such as one that was dragged from the website.
   * @param about Says why, if the user did not choose the package.
   * @returns Whether the project has it now. Resolves once the user added it or closed the question.
   */
  offer(url: string, about?: PackageOffer): Promise<boolean> {
    if (this.busy) return Promise.resolve(false);
    this.answerOffer(false);
    this.open();
    this.form = 'offer';
    this.report('');
    this.renderList();
    const add = button('Add to This Project', () => {
      void this.install(url).then(() => {
        if (!this.find(url)?.linked) return;
        this.answerOffer(true);
        if (about) this.dialog.close();
      });
    });
    add.className = 'primary';
    const content = h(
      'div',
      { class: 'package-form' },
      h('h3', { text: about?.title ?? 'Add this package?' }),
      about && h('p', { text: about.text }),
      h('p', {}, webLink(url)),
      h('p', {
        text: 'Downloads its newest version, unless you have the package already, and links it to this project.',
      }),
      h(
        'div',
        { class: 'package-actions' },
        add,
        button(about ? 'Not Now' : 'Cancel', () => {
          this.closeForm();
          this.answerOffer(false);
          if (about) this.dialog.close();
        }),
      ),
      h('p', { text: TRUST }),
    );
    this.shown = '';
    this.details.replaceChildren(content);
    add.focus();
    return new Promise((resolve) => (this.answerOffer = resolve));
  }

  /** The package from this repository. A folder of the user can have it without saying where it is from. */
  private find(url: string): CatalogPackage | undefined {
    const isSame = (other: string | undefined): boolean =>
      other?.toLowerCase() === url.toLowerCase();
    const former = FORMER_PARTS.find((part) => isSame(part.url))?.package;
    return (
      this.items.find(({ online }) => isSame(online?.url)) ??
      this.items.find(({ name }) => name === former)
    );
  }

  /** Lists, downloads and imports a package, as far as that was not done before. */
  private async install(url: string): Promise<void> {
    await this.refresh();
    let item = this.find(url);
    if (!item) {
      if (!(await this.change({ action: 'add-url', url, name: '' }))) {
        // Its name can be taken, so let the user choose another.
        const { textContent } = this.issue;
        this.openForm('add-url', url);
        return this.report('', textContent);
      }
      item = this.find(url);
    }
    if (!item) return;
    const { name, linked, available } = item;
    this.select(name);
    if (!linked) return void (await this.change({ action: 'add', name }));
    if (!available) return void (await this.change({ action: 'use', name, version: null }));
    this.renderList();
    this.renderDetails();
    this.report(`"${name}" is in this project already.`);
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
    const { online, available, linked, info, problems = [] } = item;
    const update = updateOf(item);
    const isMissing = !available && (linked || !online);
    const isWrong = isMissing || problems.length > 0;
    const used = linked ? online?.downloaded : null;
    const version = used ? versionLabel(used) : (info?.version ?? '');
    const state = isMissing
      ? missingText(item)
      : isWrong
        ? 'Needs attention'
        : update
          ? `${version} → ${update.name}`
          : version;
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
        h(
          'span',
          { class: 'package-name' },
          h('strong', { text: packageTitle(item) }),
          update &&
            h('span', {
              class: 'release-tag',
              text: 'Update',
              title: `${update.name} is available`,
            }),
        ),
        h('span', { class: isWrong ? 'missing' : 'dim', text: state }),
      ),
    );
    const isShown = this.form === null && item.name === this.selected;
    row.setAttribute('aria-pressed', String(isShown));
    return row;
  }

  // --- The chosen package -----------------------------------------------------------------------

  private renderDetails(): void {
    const item = this.items.find(({ name }) => name === this.selected);
    // Reading the list again keeps what the user opened and selected, unless there is news.
    const shown = JSON.stringify([item, this.version]);
    if (shown === this.shown) return;
    this.shown = shown;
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
      ...this.problems(item),
      ...(online ? [this.versionActions(item, online)] : []),
      ...versionNotice(item).map((text) => h('p', { class: 'package-notice', text })),
      h('div', { class: 'package-actions' }, ...this.actions(item)),
      packageChangelog(item) ?? '',
      rows(aboutPackage(item)),
    );
  }

  /** Tells what keeps the package from working, with a button if Easel can do something about it. */
  private problems({ name, problems = [], canFix }: CatalogPackage): HTMLElement[] {
    if (problems.length === 0) return [];
    const texts = problems.map((text) => h('p', { class: 'missing', text }));
    const fix = button('Get What It Needs…', () => void this.change({ action: 'add', name }));
    fix.className = 'primary';
    fix.title = 'Shows what is missing in this project, and adds it';
    return [h('div', { class: 'package-notice' }, ...texts, canFix && fix)];
  }

  /** Chooses a version of an online package for this project, and downloads it if needed. */
  private versionActions(item: CatalogPackage, online: OnlinePackage): HTMLElement {
    const { name, linked, available, url, usedVersion, versionsHere = [] } = item;
    const { versions, downloaded } = online;
    const update = updateOf(item);
    const isListed = (version: string | null | undefined): version is string =>
      versions.some((v) => v.name === version);
    const preferred = linked && downloaded ? [update?.name, downloaded.name] : [usedVersion];
    const all = [this.version, ...preferred, suggestedVersion(versions)?.name];
    const chosen = all.find(isListed) ?? usedVersion ?? null;
    // Nothing else can give the project another version than the one it says.
    const isPinned = available && url !== undefined;

    const select = h('select', { attrs: { 'aria-label': 'Version' } });
    const use = button('', () => {
      const version = select.value || chosen;
      if (linked) {
        const isMissing = !available && version === usedVersion;
        void this.change({ action: 'use', name, version: isMissing ? null : version });
      } else void this.change({ action: 'add', name, ...(version ? { version } : {}) });
    });
    for (const version of versions) {
      const notes = [formatDate(version.date)];
      if (linked && isSameVersion(version, downloaded)) notes.push('used here');
      else if (versionsHere.includes(version.name)) notes.push('downloaded');
      select.add(new Option(`${version.name} (${notes.join(', ')})`, version.name));
    }
    if (chosen !== null && isListed(chosen)) select.value = chosen;
    const label = (): void => {
      const version = select.value || chosen;
      const isUpdate = version !== null && version === update?.name;
      const isUsed = version === downloaded?.name && !isUpdate;
      // A folder of the user has a button of its own, which is the likely one.
      const isFolder = !linked && available && !downloaded;
      const text = linked ? useText(version, downloaded) : 'Import';
      use.textContent = linked && !available ? 'Download' : isFolder ? 'Import This Version' : text;
      use.hidden = linked ? isPinned && isUsed : version === null;
      use.classList.toggle('primary', !isFolder && (!linked || !available || isUpdate));
    };
    select.addEventListener('change', () => {
      this.version = select.value;
      this.shown = '';
      label();
    });
    label();
    use.title = 'Only changes this project. Others keep the version they use.';
    // A project can name a version that was not looked up yet.
    const only = versions.length === 0 && chosen !== null && h('span', { text: chosen });
    return h('div', { class: 'package-actions' }, versions.length > 0 && select, only, use);
  }

  private actions(item: CatalogPackage): HTMLElement[] {
    const { name, linked, available, online, own, url } = item;
    const downloaded = online?.downloaded;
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
    } else if (available && !downloaded) {
      const tip = 'Link your folder to this project';
      actions.push(action('Import', tip, { action: 'add', name }, true));
    }
    // Downloads are where Easel put them. An online package can also be a clone of the user's own.
    const usesShared = !own && url === undefined && !downloaded && (linked || available);
    if (!online || usesShared) {
      const tip = `Choose the folder of "${name}" for all projects`;
      actions.push(action('Locate…', tip, { action: 'locate', name }, !available && !online));
    }
    if (own) {
      const tip = 'Go back to the version that the project says. Your folder stays as it is';
      const back: PackageChange = { action: 'use', name, version: null };
      actions.push(action('Stop Using My Folder', tip, back));
    } else if (linked && online) {
      const tip = 'Choose a folder that this project uses instead, on this computer';
      actions.push(action('Use My Folder…', tip, { action: 'use-folder', name }));
      if (url !== undefined && available) {
        const tip = 'Clone the repository at this version to a folder where you can change it';
        actions.push(action('Edit a Copy…', tip, { action: 'edit-copy', name }));
      }
    }
    if (item.editor && !isAllowed(item.editor)) {
      const tip = 'Asks whether the package may do what it wants to do in Easel';
      actions.push(action('Allow in Editor…', tip, { action: 'ask-editor', name }));
    } else if (item.off) {
      const tip = 'Show the components of the package again';
      actions.push(action('Turn On in Editor', tip, { action: 'ask-editor', name }));
    }
    if (!item.off && (item.editor?.allowed || item.components)) {
      const tip = 'Take away what the package adds to Easel. It still works in games';
      actions.push(action('Turn Off in Editor', tip, { action: 'block-editor', name }));
    }
    if (available && !downloaded) {
      const hasCode = item.editor && !item.editor.noCode;
      const tip = hasCode
        ? 'Write editor/easel.d.ts again, as this version of Easel has it'
        : 'Write a first editor/index.js, with which the package can extend Easel';
      const text = hasCode ? 'Update Types' : 'Add Editor Code';
      actions.push(action(text, tip, { action: 'add-editor', name }));
    }
    if (online) {
      const tip = 'Look for new versions in the repository';
      actions.push(action('Check for Updates', tip, { action: 'check', names: [name] }));
    }
    if (!linked) {
      const tip = online
        ? 'Take it off this list. Projects that use it keep their versions'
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
    this.shown = '';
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
    const progress = PROGRESS[action];
    this.report(progress ?? '');
    this.busy = this.dialog.inert = true;
    // The others are done at once, or ask for a folder.
    const working = progress === undefined ? null : loadingNote();
    if (working) this.main.append(working);
    try {
      await this.beforeChange(action);
      const result = await this.bridge.change(change);
      if (!result) {
        this.report('');
        return false;
      }
      if (!KEEPS_SHOWN.includes(action)) this.select(result.name);
      await this.refresh();
      const { name, count = this.items.filter(updateOf).length } = result;
      const item = this.items.find((other) => other.name === name);
      if (result.warning) this.report('', result.warning);
      else this.report(DONE[action](name, count, item));
      return true;
    } catch (error) {
      await this.refresh(); // some of it can have been done
      this.report('', reasonOf(error));
      return false;
    } finally {
      working?.remove();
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
    text: 'Enter the address of the repository of a package, for example on GitHub. You choose the version next.',
    submit: 'Add',
  },
  register: {
    title: 'Add from Folder',
    text: 'Choose the folder of a package, with index.js, scripts/, assets/, components/, game/ or editor/. Its files stay where they are, and changes to them affect every project that uses the package.',
    submit: 'Choose Folder…',
  },
  create: {
    title: 'New Package',
    text: 'Creates a folder with index.js, scripts/, assets/ and a package.json that describes the package.',
    submit: 'Create Package…',
  },
};

/** After these, the details go on showing the same package. */
const KEEPS_SHOWN: readonly PackageAction[] = ['check', 'unregister', 'clean'];

const PROGRESS: Partial<Record<PackageAction, string>> = {
  'add-url': 'Looking for the package…',
  add: 'Importing…',
  use: 'Getting this version…',
  check: 'Checking for updates…',
};

/** @param count How many packages have an update, or how many versions were removed. */
type DoneText = (name: string, count: number, item: CatalogPackage | undefined) => string;

const DONE: Readonly<Record<PackageAction, DoneText>> = {
  create: (name) => `Created "${name}". Choose Import to use it here.`,
  register: (name) => `Added "${name}". Choose Import to use it here.`,
  locate: (name) => `Updated the folder of "${name}" for all projects.`,
  add: (name) => `Imported "${name}" into this project.`,
  use: (name, _count, item) => {
    const version = item?.online?.downloaded;
    return `This project uses "${name}"${version ? ` ${versionLabel(version)}` : ''}.`;
  },
  remove: (name) => `Removed "${name}" from this project. Its files are unchanged.`,
  'use-folder': (name) => `This project uses your folder of "${name}".`,
  'edit-copy': (name) => `This project uses your copy of "${name}", which you can change.`,
  'ask-editor': (name, _count, item) => {
    const { allowed = true, noCode, uses = [] } = item?.editor ?? {};
    const what = noCode
      ? uses.map((use) => describeUse(use, false)).join(', and ')
      : 'extend the editor';
    return allowed
      ? `"${name}" can ${what}.`
      : `"${name}" cannot ${what}. It still works in games.`;
  },
  'block-editor': (name) =>
    `"${name}" is turned off in the editor. It still works in games, and scenes keep its components.`,
  'add-editor': () => 'Wrote the editor/ folder of the package. Import the package to run it.',
  unregister: (name) => `Took "${name}" off the list.`,
  'add-url': (name) => `Added "${name}". Choose a version and import it.`,
  check: (_name, updates) =>
    updates === 0
      ? 'No updates for this project.'
      : `${updates} ${updates === 1 ? 'package has an update' : 'packages have updates'}.`,
  clean: (_name, versions) =>
    versions === 0
      ? 'Every downloaded version is used by a project.'
      : `Moved ${versions} ${versions === 1 ? 'version' : 'versions'} to the trash.`,
};

/** Whether the editor code of a package can do all that it wants to. */
function isAllowed({ allowed, uses = [], can = [] }: PackageEditorCode): boolean {
  return allowed === true && uses.length === can.length;
}

/** A newer version for the open project. Null if there is none, or if it does not use a version. */
function updateOf({ linked, online }: CatalogPackage): PackageVersion | null {
  return linked && online ? packageUpdate(online) : null;
}

/** Says what choosing a version does for a project that uses another one. */
function useText(version: string | null, used: PackageVersion | null | undefined): string {
  if (version === null || !used) return 'Use This Version';
  const order = used.branch ? 1 : compareVersions(version, used.name);
  if (order === 0) return 'Use This Version';
  return `${order > 0 ? 'Update' : 'Downgrade'} to ${version}`;
}

function isSameVersion(a: PackageVersion, b: PackageVersion | null): boolean {
  return a.name === b?.name && a.commit === b.commit;
}

/** Says what counts in the project if that is not a version that it says, or that there is none. */
function versionNotice(item: CatalogPackage): string[] {
  const { linked, own, available, url, online, usedVersion } = item;
  if (own) {
    return [
      available
        ? 'This project uses your folder on this computer. Everyone else who opens it gets the version it says.'
        : 'The folder that you chose for this project is gone.',
    ];
  }
  const shared = online?.downloaded;
  const hasVersions = !online?.checked || online.versions.length > 0;
  if (linked && shared?.branch) {
    const next = hasVersions
      ? 'Choose a version, which has only what its author finished.'
      : 'It stays the same until its author publishes a version.';
    return [`This project uses ${versionLabel(shared)}, which is not a version. ${next}`];
  }
  if (!hasVersions && !available) {
    return ['Its author has not published a version yet, so it cannot be added to a project.'];
  }
  if (!linked || !shared || url !== undefined) return [];
  const says = usedVersion && usedVersion !== shared.name ? `It says ${usedVersion}. ` : '';
  return [
    `This project uses the copy of ${shared.name} that older projects share. ${says}Choose a version to give the project its own.`,
  ];
}

/** The packages in the groups of the list, without the groups that are empty. */
function groups(
  items: readonly CatalogPackage[],
): { label: string; items: readonly CatalogPackage[] }[] {
  const isHere = ({ available, online, versionsHere = [] }: CatalogPackage): boolean =>
    available || !online || versionsHere.length > 0;
  const all = [
    { label: 'In this project', items: items.filter((item) => item.linked) },
    { label: 'On this computer', items: items.filter((item) => !item.linked && isHere(item)) },
    { label: 'Not downloaded', items: items.filter((item) => !item.linked && !isHere(item)) },
  ];
  return all.filter((group) => group.items.length > 0);
}

function missingText({ online, own }: CatalogPackage): string {
  return online && !own ? 'Not downloaded' : 'Missing folder';
}

function versionLabel({ name, commit, branch }: PackageVersion): string {
  return branch ? `${name} at ${commit.slice(0, 7)}` : name;
}

function aboutPackage(item: CatalogPackage): Row[] {
  const { name, folder, linked, online, info, modified } = item;
  const downloaded = linked ? online?.downloaded : null;
  const list: Row[] = [
    ['Name in code', name],
    ['In this project', linkedText(item)],
    ['Downloaded', downloadedText(item)],
  ];
  const version = downloaded ? versionLabel(downloaded) : info?.version;
  if (version) list.push(['Version', version]);
  for (const [label, isOptional] of [
    ['Needs', false],
    ['Also works with', true],
  ] as const) {
    const texts = (item.needs ?? [])
      .filter(({ optional = false }) => optional === isOptional)
      .map((need) => `${need.name} ${describeNeed(need.version)}`);
    if (texts.length > 0) list.push([label, texts.join(', ')]);
  }
  if (item.neededBy) list.push(['Needed by', item.neededBy.join(', ')]);
  if (info?.author) list.push(['Author', info.author]);
  if (info?.license) list.push(['License', info.license]);
  if (info?.keywords) {
    const words = info.keywords.map((text) => h('span', { text }));
    list.push(['Keywords', h('div', { class: 'package-keywords' }, ...words)]);
  }
  if (info?.homepage) list.push(['Website', webLink(info.homepage)]);
  if (item.extendsEditor || item.editor) {
    const { allowed, noCode = false, uses = [], can = [] } = item.editor ?? {};
    const state = allowed === false ? 'Yes, but it is turned off' : 'Yes, if you allow it';
    if (!noCode) list.push(['Extends the editor', allowed ? 'Yes' : state]);
    const wants = uses.filter((use) => !can.includes(use));
    const texts = (list: readonly PackageUse[]): string =>
      list.map((use) => describeUse(use, !noCode)).join(', ');
    if (can.length > 0) list.push([noCode ? 'It can' : 'It can also', texts(can)]);
    if (wants.length > 0) list.push([noCode ? 'It wants to' : 'It also wants to', texts(wants)]);
  }
  if (item.components) {
    const titles = item.components.map(({ title }) => title).join(', ');
    list.push(['Adds components', item.off ? `${titles} (turned off)` : titles]);
  }
  if (online) {
    const latest = suggestedVersion(online.versions);
    const update = updateOf(item);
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

function linkedText({ linked, auto, neededBy }: CatalogPackage): string {
  if (!linked) return 'No';
  if (!auto) return 'Yes';
  return neededBy
    ? 'Yes, because another package needs it'
    : 'Yes, but no package needs it anymore';
}

function downloadedText(item: CatalogPackage): string {
  const { linked, available, own, online, versionsHere = [] } = item;
  if (own && available) return 'Uses your folder, in this project only';
  if (available && !online?.downloaded) return 'Uses a folder of your own';
  if (linked || !online) return available ? 'Yes' : online && !own ? 'No' : missingText(item);
  return versionsHere.length > 0 ? versionsHere.join(', ') : available ? 'Yes' : 'No';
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
