import type { PlayInstances } from '../../../shared/ipc';
import { h } from './dom';
import { icon } from './icons';
import { PlayMenu } from './play-menu';

/** How a button or an option of Play that a package adds looks now. */
export interface ToolbarButtonState {
  /** What it is called. */
  name: string;
  /** Shown while the mouse is over it. */
  title: string;
  /** Whether what it switches is on. Undefined if it switches nothing. */
  isActive?: boolean | undefined;
  isBusy: boolean;
  isHidden: boolean;
}

/** What {@link Toolbar.addButton} or {@link Toolbar.addPlayOption} added. */
export interface ToolbarButton {
  update(state: ToolbarButtonState): void;
  remove(): void;
}

/** The strip above the panels, with Play and what packages add beside it. */
export class Toolbar {
  readonly element: HTMLElement;
  private readonly playButton: HTMLButtonElement;
  private readonly instances: PlayMenu;
  /** What packages add beside Play: a group of buttons for each of them. */
  private readonly packageButtons = h('div', { class: 'package-tools' });
  private readonly packageGroups = new Map<string, HTMLElement>();

  /**
   * @param playControls Buttons to show next to Play.
   * @param playInEditor Those of Play in Editor, right beside it.
   */
  constructor(
    onPlay: () => void,
    onInstancesChange: (instances: PlayInstances) => void = () => undefined,
    playControls: readonly HTMLElement[] = [],
    onPauseChange: (pauseWhileEditing: boolean) => void = () => undefined,
    playInEditor: HTMLElement | null = null,
  ) {
    this.playButton = h('button', {
      class: 'split-main play-button',
      title: 'Play in a new window (Ctrl+P). Click again for more players.',
      attrs: { type: 'button', 'aria-label': 'Play' },
    });
    this.playButton.appendChild(icon('play'));
    this.playButton.addEventListener('click', onPlay);
    this.instances = new PlayMenu(onInstancesChange, onPauseChange);
    const play = h(
      'div',
      { class: 'play-controls' },
      h(
        'div',
        { class: 'split-button' },
        this.playButton,
        this.instances.button,
        this.instances.menu,
      ),
      playInEditor,
      this.packageButtons,
      ...playControls,
    );

    this.element = h('div', { class: 'toolbar' }, play);
  }

  get playInstances(): PlayInstances {
    return this.instances.instances;
  }

  set playInstances(instances: PlayInstances) {
    this.instances.instances = instances;
  }

  get pauseWhileEditing(): boolean {
    return this.instances.pauseWhileEditing;
  }

  set pauseWhileEditing(pauses: boolean) {
    this.instances.pauseWhileEditing = pauses;
  }

  /**
   * Adds a button beside Play. It shows with the first {@link ToolbarButton.update}.
   * @param owner The package. The buttons of one are joined, in the order they were added.
   */
  addButton(owner: string, picture: SVGElement, action: () => void): ToolbarButton {
    const group = this.packageGroups.get(owner) ?? h('div', { class: 'tool-group' });
    this.packageGroups.set(owner, group);
    const button = h('button', { class: 'tool-button', attrs: { type: 'button' } }, picture);
    button.addEventListener('click', action);
    // Keeps its place while the button is hidden, as the borders are between those that show.
    const place = document.createComment('');
    group.append(place);
    const showGroup = (): void => {
      if (group.childElementCount === 0) group.remove();
      else if (!group.isConnected) {
        const shown = [...this.packageGroups.values()].filter((g) => g.childElementCount > 0);
        this.packageButtons.replaceChildren(...shown);
      }
    };
    return {
      update: ({ name, title, isActive, isBusy, isHidden }) => {
        button.title = title;
        button.setAttribute('aria-label', name);
        button.setAttribute('aria-busy', String(isBusy));
        button.classList.toggle('active', isActive === true);
        if (isActive !== undefined) button.setAttribute('aria-pressed', String(isActive));
        if (isHidden) button.remove();
        else if (!button.isConnected) place.after(button);
        showGroup();
      },
      remove: () => {
        button.remove();
        place.remove();
        showGroup();
        if (group.childNodes.length === 0) this.packageGroups.delete(owner);
      },
    };
  }

  /**
   * Adds an option to the menu of the arrow beside Play. The menu stays open when it is clicked, like
   * with the other settings in there.
   */
  addPlayOption(action: () => void): ToolbarButton {
    return this.instances.addOption(action);
  }

  /** Shows that a game is starting. The button still works, to start another one. */
  setStarting(isStarting: boolean): void {
    this.playButton.setAttribute('aria-busy', String(isStarting));
  }
}
