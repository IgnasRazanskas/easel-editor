import type { Editor, TransformSpace } from '../core/editor';
import { h } from './dom';
import { icon, type IconName } from './icons';

interface SpaceChoice {
  space: TransformSpace;
  label: string;
  icon: IconName;
  title: string;
}

/** The gizmo spaces in the order of the menu, like Blender's transform orientations. */
export const SPACE_CHOICES: SpaceChoice[] = [
  {
    space: 'world',
    label: 'Global',
    icon: 'globalSpace',
    title: 'Gizmos follow the world axes',
  },
  {
    space: 'local',
    label: 'Local',
    icon: 'localSpace',
    title: "Gizmos follow the active object's rotation; each object moves along its own axes",
  },
  {
    space: 'normal',
    label: 'Normal',
    icon: 'normalSpace',
    title: "All selected objects move and turn together along the active object's axes",
  },
  {
    space: 'view',
    label: 'View',
    icon: 'viewSpace',
    title: 'Gizmos face the scene view: X points right, Y up and Z toward you',
  },
  {
    space: 'parent',
    label: 'Parent',
    icon: 'parentSpace',
    title: "Gizmos follow the active object's parent, or the world axes without a parent",
  },
];

/**
 * The gizmo space above the scene view: a button that shows the space and opens a menu of all of them.
 * `X` switches between Global and the other space chosen last (see {@link Editor.toggleSpace}).
 */
export class SpaceMenu {
  readonly element: HTMLElement;
  private readonly button: HTMLButtonElement;
  private readonly menu: HTMLElement;
  private readonly items: { item: HTMLButtonElement; space: TransformSpace }[];

  constructor(private readonly editor: Editor) {
    this.button = h('button', {
      class: 'space-button',
      attrs: {
        type: 'button',
        'aria-label': 'Gizmo space',
        'aria-haspopup': 'menu',
        'aria-expanded': 'false',
      },
    });
    this.menu = h('div', {
      class: 'view-popover space-menu',
      attrs: { popover: 'auto', role: 'menu', 'aria-label': 'Gizmo spaces' },
    });
    this.button.popoverTargetElement = this.menu;

    this.items = SPACE_CHOICES.map(({ space, label, icon: name, title }) => {
      const item = h(
        'button',
        { class: 'space-option', title, attrs: { type: 'button', role: 'menuitemradio' } },
        icon(name),
        label,
      );
      item.addEventListener('click', () => {
        editor.setSpace(space);
        this.close();
        this.button.focus();
      });
      this.menu.appendChild(item);
      return { item, space };
    });

    this.menu.addEventListener('toggle', (event) => {
      const open = event.newState === 'open';
      this.button.setAttribute('aria-expanded', String(open));
      this.button.classList.toggle('open', open);
      if (open) this.items.find(({ space }) => space === editor.space)?.item.focus();
    });
    this.menu.addEventListener('keydown', (event) => this.onMenuKey(event));

    this.element = h('div', { class: 'space-controls' }, this.button, this.menu);
    this.element.addEventListener('keydown', (event) => {
      // Let the browser close the menu before the editor clears the selection.
      if (event.key === 'Escape' && this.button.getAttribute('aria-expanded') === 'true')
        event.stopPropagation();
    });

    editor.events.on('space-changed', () => this.update());
    this.update();
  }

  private close(): void {
    // Without the popover API, as in tests, the menu is not shown anyway.
    if (typeof this.menu.hidePopover === 'function' && this.menu.matches(':popover-open'))
      this.menu.hidePopover();
  }

  /** Up and Down move between the spaces, Home and End to the first and last. */
  private onMenuKey(event: KeyboardEvent): void {
    const buttons = this.items.map(({ item }) => item);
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
    const current = SPACE_CHOICES.find(({ space }) => space === this.editor.space)!;
    this.button.replaceChildren(
      icon(current.icon),
      h('span', { class: 'bar-label', text: current.label }),
      h('span', { class: 'space-caret' }, icon('caretDown')),
    );
    const otherSpace = this.editor.space === 'world' ? this.editor.otherSpace : 'world';
    const other = SPACE_CHOICES.find(({ space }) => space === otherSpace)!.label;
    this.button.title = `${current.label}: ${current.title}. Click to choose a space, or press X for ${other}.`;
    for (const { item, space } of this.items) {
      const checked = space === this.editor.space;
      item.classList.toggle('active', checked);
      item.setAttribute('aria-checked', String(checked));
    }
  }
}
