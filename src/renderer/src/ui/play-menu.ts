import type { PlayInstances } from '../../../shared/ipc';
import { h } from './dom';
import { icon } from './icons';
import type { ToolbarButton } from './toolbar';

const CHOICES: { instances: PlayInstances; label: string }[] = [
  { instances: 1, label: '1 instance' },
  { instances: 2, label: '2 instances' },
];

/**
 * The arrow joined to Play and the menu it opens: how many instances each Play window runs, whether
 * games wait while the scene is edited, and what packages add.
 */
export class PlayMenu {
  readonly button: HTMLButtonElement;
  readonly menu: HTMLElement;
  private readonly items: { item: HTMLButtonElement; instances: PlayInstances }[];
  private readonly pauseItem: HTMLButtonElement;
  private chosen: PlayInstances = 1;
  private pauses = true;

  constructor(
    onChoose: (instances: PlayInstances) => void,
    onPauseChange: (pauseWhileEditing: boolean) => void,
  ) {
    this.button = h('button', {
      class: 'split-arrow play-menu-button',
      attrs: {
        type: 'button',
        'aria-label': 'Play instances',
        'aria-haspopup': 'menu',
        'aria-expanded': 'false',
      },
    });
    this.button.appendChild(icon('caretDown'));
    this.menu = h('div', {
      class: 'view-popover play-menu',
      attrs: { popover: 'auto', role: 'menu', 'aria-label': 'Play instances' },
    });
    this.button.popoverTargetElement = this.menu;

    this.items = CHOICES.map(({ instances, label }) => {
      const item = h('button', {
        class: 'play-option',
        text: label,
        attrs: { type: 'button', role: 'menuitemradio' },
      });
      item.addEventListener('click', () => {
        const changed = instances !== this.chosen;
        this.instances = instances;
        this.close();
        this.button.focus();
        if (changed) onChoose(instances);
      });
      this.menu.appendChild(item);
      return { item, instances };
    });

    this.pauseItem = h('button', {
      class: 'play-option play-toggle',
      title: 'Open Play windows wait while you change the scene, until you click one of them.',
      attrs: { type: 'button', role: 'menuitemcheckbox' },
    });
    this.pauseItem.append(h('span', { class: 'play-check' }), 'Pause while editing');
    this.pauseItem.addEventListener('click', () => {
      this.pauseWhileEditing = !this.pauses;
      onPauseChange(this.pauses);
    });
    this.menu.append(
      h('div', { class: 'play-separator', attrs: { role: 'separator' } }),
      this.pauseItem,
    );

    this.menu.addEventListener('toggle', (event) => {
      const open = event.newState === 'open';
      this.button.setAttribute('aria-expanded', String(open));
      this.button.classList.toggle('active', open);
      if (open) this.items.find(({ instances }) => instances === this.chosen)?.item.focus();
    });
    this.menu.addEventListener('keydown', (event) => this.onMenuKey(event));
    const keepEscape = (event: KeyboardEvent): void => {
      // Let the browser close the menu before the editor clears the selection.
      if (event.key === 'Escape' && this.button.getAttribute('aria-expanded') === 'true')
        event.stopPropagation();
    };
    this.button.addEventListener('keydown', keepEscape);
    this.menu.addEventListener('keydown', keepEscape);

    this.update();
  }

  get instances(): PlayInstances {
    return this.chosen;
  }

  set instances(instances: PlayInstances) {
    this.chosen = instances;
    this.update();
  }

  get pauseWhileEditing(): boolean {
    return this.pauses;
  }

  set pauseWhileEditing(pauses: boolean) {
    this.pauses = pauses;
    this.update();
  }

  /** Adds an option below the others. It shows with the first {@link ToolbarButton.update}. */
  addOption(action: () => void): ToolbarButton {
    const label = document.createTextNode('');
    const check = h('span', { class: 'play-check' });
    const item = h('button', { class: 'play-option play-toggle', attrs: { type: 'button' } });
    item.append(check, label);
    item.addEventListener('click', action);
    // Keeps its place while the option is hidden.
    const place = document.createComment('');
    this.menu.append(place);
    return {
      update: ({ name, title, isActive, isBusy, isHidden }) => {
        label.data = name;
        item.title = title;
        item.setAttribute('role', isActive === undefined ? 'menuitem' : 'menuitemcheckbox');
        if (isActive !== undefined) item.setAttribute('aria-checked', String(isActive));
        item.setAttribute('aria-busy', String(isBusy));
        if (isHidden) item.remove();
        else if (!item.parentNode) place.after(item);
      },
      remove: () => {
        item.remove();
        place.remove();
      },
    };
  }

  private close(): void {
    // Without the popover API, as in tests, the menu is not shown anyway.
    if (typeof this.menu.hidePopover === 'function' && this.menu.matches(':popover-open'))
      this.menu.hidePopover();
  }

  /** Up and Down move between the items, Home and End to the first and last. */
  private onMenuKey(event: KeyboardEvent): void {
    const buttons = [...this.menu.querySelectorAll('button')];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next: Record<string, number> = {
      ArrowDown: (at + 1) % buttons.length,
      ArrowUp: (at - 1 + buttons.length) % buttons.length,
      Home: 0,
      End: buttons.length - 1,
    };
    if (!(event.key in next)) return;
    event.preventDefault();
    event.stopPropagation();
    buttons[next[event.key]!]?.focus();
  }

  private update(): void {
    // The arrow shows no text, so the tooltip says which one is chosen.
    this.button.title = `Instances per Play window: ${this.chosen}. Two run side by side.`;
    for (const { item, instances } of this.items) {
      const checked = instances === this.chosen;
      item.classList.toggle('active', checked);
      item.setAttribute('aria-checked', String(checked));
    }
    this.pauseItem.setAttribute('aria-checked', String(this.pauses));
  }
}
