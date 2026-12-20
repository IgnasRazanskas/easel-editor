import type { PlayInstances } from '../../../shared/ipc';
import type { Editor, ToolMode } from '../core/editor';
import { h } from './dom';
import { icon, type IconName } from './icons';
import { SnapControls } from './snap-controls';

const TOOLS: { mode: ToolMode; label: string; key: string; icon: IconName }[] = [
  { mode: 'translate', label: 'Move', key: 'W', icon: 'move' },
  { mode: 'rotate', label: 'Rotate', key: 'E', icon: 'rotate' },
  { mode: 'scale', label: 'Scale', key: 'R', icon: 'scale' },
];

/** The strip above the panels: transform tools, the Global/Local gizmo space, snapping and Play. */
export class Toolbar {
  readonly element: HTMLElement;
  private readonly playButton: HTMLButtonElement;
  private readonly instances: HTMLSelectElement;

  constructor(editor: Editor, onPlay: () => void) {
    const group = h('div', {
      class: 'tool-group',
      attrs: { role: 'radiogroup', 'aria-label': 'Tools' },
    });
    const buttons = TOOLS.map((tool) => {
      const button = h('button', {
        class: 'tool-button',
        title: `${tool.label} (${tool.key})`,
        attrs: { type: 'button', role: 'radio', 'aria-label': tool.label },
      });
      button.appendChild(icon(tool.icon));
      button.addEventListener('click', () => editor.setTool(tool.mode));
      group.appendChild(button);
      return { button, mode: tool.mode };
    });

    const update = (): void => {
      for (const { button, mode } of buttons) {
        const active = mode === editor.tool;
        button.classList.toggle('active', active);
        button.setAttribute('aria-checked', String(active));
      }
    };
    editor.events.on('tool-changed', update);
    update();

    // Unity's handle-rotation toggle: gizmos follow the world axes or the active object.
    const space = h('button', {
      class: 'space-button',
      attrs: { type: 'button', 'aria-label': 'Gizmo space' },
    });
    space.addEventListener('click', () => editor.toggleSpace());
    const updateSpace = (): void => {
      const local = editor.space === 'local';
      space.replaceChildren(icon(local ? 'localSpace' : 'globalSpace'), local ? 'Local' : 'Global');
      space.title = local
        ? "Gizmos follow the selected object's rotation. Click or press X for Global."
        : 'Gizmos follow the world axes. Click or press X for Local.';
    };
    editor.events.on('space-changed', updateSpace);
    updateSpace();

    this.playButton = h('button', {
      class: 'play-button',
      title: 'Play in a new window (Ctrl+P). Click again for more players.',
      attrs: { type: 'button', 'aria-label': 'Play' },
    });
    this.playButton.appendChild(icon('play'));
    this.playButton.addEventListener('click', onPlay);
    this.instances = h(
      'select',
      {
        class: 'play-instances',
        title: 'Instances per Play window. Two run side by side.',
        attrs: { 'aria-label': 'Play instances' },
      },
      h('option', { attrs: { value: '1' }, text: '1 instance' }),
      h('option', { attrs: { value: '2' }, text: '2 instances' }),
    );
    const play = h('div', { class: 'play-controls' }, this.playButton, this.instances);

    const snap = new SnapControls(editor);

    this.element = h('div', { class: 'toolbar' }, group, space, snap.element, play);
  }

  get playInstances(): PlayInstances {
    return this.instances.value === '2' ? 2 : 1;
  }

  /** Shows that a game is starting. The button still works, to start another one. */
  setStarting(isStarting: boolean): void {
    this.playButton.setAttribute('aria-busy', String(isStarting));
  }
}
