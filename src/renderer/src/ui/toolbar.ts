import type { PlayInstances } from '../../../shared/ipc';
import type { Editor, ToolMode } from '../core/editor';
import { h } from './dom';
import { icon, type IconName } from './icons';
import { PlayMenu } from './play-menu';
import { SnapControls } from './snap-controls';
import { SpaceMenu } from './space-menu';

const TOOLS: { mode: ToolMode; label: string; key: string; icon: IconName }[] = [
  { mode: 'translate', label: 'Move', key: 'W', icon: 'move' },
  { mode: 'rotate', label: 'Rotate', key: 'E', icon: 'rotate' },
  { mode: 'scale', label: 'Scale', key: 'R', icon: 'scale' },
];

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

/** The strip above the panels: transform tools, the gizmo space, snapping and Play. */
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
    editor: Editor,
    onPlay: () => void,
    onInstancesChange: (instances: PlayInstances) => void = () => undefined,
    playControls: readonly HTMLElement[] = [],
    onPauseChange: (pauseWhileEditing: boolean) => void = () => undefined,
    playInEditor: HTMLElement | null = null,
  ) {
    const group = h('div', {
      class: 'tool-group',
      attrs: { role: 'radiogroup', 'aria-label': 'Tools' },
    });
    const buttons = TOOLS.map((tool) => {
      const button = h('button', {
        class: 'tool-button',
        title: `${tool.label} (${tool.key})`,
        attrs: {
          type: 'button',
          role: 'radio',
          'aria-label': tool.label,
          'aria-keyshortcuts': tool.key,
        },
      });
      button.appendChild(icon(tool.icon));
      button.addEventListener('click', () => editor.setTool(tool.mode));
      group.appendChild(button);
      return { button, mode: tool.mode };
    });

    const update = (): void => {
      for (const { button, mode } of buttons) {
        const active = mode === editor.tool && editor.packageTool === null;
        button.classList.toggle('active', active);
        button.setAttribute('aria-checked', String(active));
      }
    };
    editor.events.on('tool-changed', update);
    editor.events.on('package-tool-changed', update);
    update();

    const space = new SpaceMenu(editor);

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

    const snap = new SnapControls(editor);

    this.element = h('div', { class: 'toolbar' }, group, space.element, snap.element, play);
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
