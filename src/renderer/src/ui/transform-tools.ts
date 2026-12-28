import type { Editor, ToolMode } from '../core/editor';
import { h } from './dom';
import { icon, type IconName } from './icons';
import { SnapControls } from './snap-controls';
import { SpaceMenu } from './space-menu';

const TOOLS: { mode: ToolMode; label: string; key: string; icon: IconName }[] = [
  { mode: 'translate', label: 'Move', key: 'W', icon: 'move' },
  { mode: 'rotate', label: 'Rotate', key: 'E', icon: 'rotate' },
  { mode: 'scale', label: 'Scale', key: 'R', icon: 'scale' },
];

/** The controls above the scene view for its gizmo: the tools, the gizmo space and snapping. */
export function transformTools(editor: Editor): HTMLElement {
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
  const snap = new SnapControls(editor);
  return h('div', { class: 'transform-tools' }, group, space.element, snap.element);
}
