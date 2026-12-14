import type { Editor, ToolMode } from '../core/editor';
import { h } from './dom';
import { icon, type IconName } from './icons';

const TOOLS: { mode: ToolMode; label: string; key: string; icon: IconName }[] = [
  { mode: 'translate', label: 'Move', key: 'W', icon: 'move' },
  { mode: 'rotate', label: 'Rotate', key: 'E', icon: 'rotate' },
  { mode: 'scale', label: 'Scale', key: 'R', icon: 'scale' },
];

/** The strip above the panels with the transform tool buttons. */
export class Toolbar {
  readonly element: HTMLElement;

  constructor(editor: Editor) {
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

    this.element = h('div', { class: 'toolbar' }, group);
  }
}
