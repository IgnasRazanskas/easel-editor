import type { PackagesBridge } from '../../../shared/ipc';
import type { LocalPackage } from '../../../shared/packages';
import { h } from './dom';
import { reasonOf } from './reason-of';
import { button } from './settings-dialog';

type PackageAction = 'create' | 'register' | 'locate' | 'add' | 'remove';

/** Lists both the project's links and registered packages that can be added to it. */
export class PackageManager {
  readonly button = button('Packages', () => this.open());
  private readonly name = h('input', {
    attrs: {
      'aria-label': 'Package name',
      placeholder: 'Package name, e.g. tween',
      spellcheck: 'false',
    },
  });
  private readonly list = h('div', { class: 'package-list' });
  private readonly issue = h('span', { attrs: { role: 'alert' } });
  private readonly status = h('span', { attrs: { role: 'status' } });
  private readonly dialog = h('dialog', {
    class: 'game-settings package-manager',
    attrs: { 'aria-label': 'Package Manager' },
  });
  private missing = new Set<string>();
  private busy = false;

  constructor(
    private readonly bridge: PackagesBridge,
    private readonly beforeChange: (action: PackageAction, name: string) => Promise<void>,
  ) {
    this.button.className = 'space-button';
    this.button.title = 'Open Package Manager';
    this.dialog.append(
      h('h2', { text: 'Package Manager' }),
      h(
        'div',
        { class: 'package-intro' },
        h('p', {
          text: 'Link trusted folders to share scripts, prefabs and assets. Edits affect every project that uses the package.',
        }),
        h(
          'div',
          { class: 'package-actions' },
          this.name,
          button('Create Package…', () => void this.change('create', this.name.value.trim())),
          button('Register Folder…', () => void this.change('register', this.name.value.trim())),
        ),
        h('p', {
          text: 'Create a folder with index.js, scripts/ and assets/ or register an existing one. Choose Add to use it here.',
        }),
      ),
      this.list,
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

  update(links: LocalPackage[]): void {
    const missing = new Set(links.filter((item) => !item.available).map((item) => item.name));
    const show = [...missing].some((name) => !this.missing.has(name));
    this.missing = missing;
    this.button.textContent = missing.size ? `Packages · ${missing.size} missing` : 'Packages';
    this.button.classList.toggle('missing', missing.size > 0);
    if (show) this.open();
    else if (this.dialog.open && !this.busy) void this.refresh();
  }

  open(): void {
    if (!this.dialog.open) {
      this.name.value = '';
      this.status.textContent = '';
      this.issue.textContent = '';
      document.body.append(this.dialog);
      this.dialog.showModal();
    }
    void this.refresh();
  }

  private async refresh(): Promise<void> {
    try {
      const items = await this.bridge.list();
      this.list.replaceChildren();
      for (const linked of [true, false]) {
        const group = items
          .filter((item) => item.linked === linked)
          .sort(
            (a, b) => Number(a.available) - Number(b.available) || a.name.localeCompare(b.name),
          );
        this.list.append(h('h3', { text: linked ? 'In this project' : 'On this computer' }));
        if (group.length) this.list.append(...group.map((item) => this.row(item)));
        else
          this.list.append(
            h('p', { text: linked ? 'No packages linked yet.' : 'No other packages registered.' }),
          );
      }
    } catch (error) {
      this.issue.textContent = reasonOf(error);
    }
  }

  private row({ name, folder, linked, available }: LocalPackage): HTMLElement {
    const locate = button('Locate…', () => void this.change('locate', name));
    locate.title = `Choose the folder of "${name}" for all projects`;
    const action = button(
      linked ? 'Remove' : 'Add',
      () => void this.change(linked ? 'remove' : 'add', name),
    );
    action.title = linked ? 'Remove this link and keep the original files' : 'Link to this project';
    if (!linked) action.className = 'primary';
    if (!available) locate.className = 'primary';
    return h(
      'div',
      { class: 'package-row' },
      h(
        'div',
        {},
        h('strong', { text: name }),
        !available && h('span', { class: 'missing', text: 'Missing folder' }),
        h('p', { text: folder ?? 'No folder registered on this computer.' }),
      ),
      locate,
      (linked || available) && action,
    );
  }

  private async change(action: PackageAction, name: string): Promise<void> {
    if (this.busy) return;
    this.issue.textContent = '';
    this.status.textContent = '';
    if (!name) {
      this.issue.textContent = 'Enter a package name first.';
      this.name.focus();
      return;
    }
    this.busy = this.dialog.inert = true;
    try {
      await this.beforeChange(action, name);
      const result = await this.bridge.change({ action, name });
      if (!result) return;
      if (action === 'create' || action === 'register') this.name.value = '';
      this.status.textContent = {
        create: `Created "${name}". Choose Add to link it.`,
        register: `Registered "${name}". Choose Add to link it.`,
        locate: `Updated the folder of "${name}" for all projects.`,
        add: `Linked "${name}" to this project.`,
        remove: `Removed the link to "${name}". Its files are unchanged.`,
      }[action];
      if (result.warning) {
        this.status.textContent = '';
        this.issue.textContent = result.warning;
      }
      await this.refresh();
    } catch (error) {
      this.issue.textContent = reasonOf(error);
    } finally {
      this.busy = this.dialog.inert = false;
    }
  }
}
