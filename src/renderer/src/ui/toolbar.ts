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

/** The strip above the panels: transform tools, the gizmo space, snapping and Play. */
export class Toolbar {
  readonly element: HTMLElement;
  private readonly playButton: HTMLButtonElement;
  private readonly instances: PlayMenu;
  /** What packages add beside Play. */
  private readonly packageButtons = h('div', { class: 'tool-group' });

  /** @param playControls Buttons to show next to Play. */
  constructor(
    editor: Editor,
    onPlay: () => void,
    onInstancesChange: (instances: PlayInstances) => void = () => undefined,
    playControls: readonly HTMLElement[] = [],
    onPauseChange: (pauseWhileEditing: boolean) => void = () => undefined,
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
      ...playControls,
      this.packageButtons,
    );
    this.packageButtons.hidden = true;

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

  /** Adds a button beside Play. @returns What takes it away. */
  addButton(picture: SVGElement, name: string, action: () => void): () => void {
    const attrs = { type: 'button', 'aria-label': name };
    const button = h('button', { class: 'tool-button', title: name, attrs }, picture);
    button.addEventListener('click', action);
    const update = (): void => {
      this.packageButtons.hidden = this.packageButtons.childElementCount === 0;
    };
    this.packageButtons.append(button);
    update();
    return () => {
      button.remove();
      update();
    };
  }

  /** Shows that a game is starting. The button still works, to start another one. */
  setStarting(isStarting: boolean): void {
    this.playButton.setAttribute('aria-busy', String(isStarting));
  }
}
