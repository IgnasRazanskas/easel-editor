import {
  LOOK_COLOR_NAMES,
  LOOK_COLORS,
  sameSceneIcon,
  SCENE_ICONS,
  type LookColor,
  type SceneIcon,
} from '../../../shared/object-looks';
import { showInLayer } from './context-menu';
import { h } from './dom';
import { icon, sceneIconName } from './icons';

export interface SceneIconPickerOptions {
  /** The icon that all of the objects have. Null for none, undefined if they differ. */
  current: () => SceneIcon | null | undefined;
  choose: (icon: SceneIcon | null) => void;
  /** Changes the color of the icons that the objects have. */
  recolor: (color: LookColor) => void;
}

/** The color for the next icon that is chosen for an object without one. */
let lastColor: LookColor = 'blue';

/**
 * Offers the icons and labels that mark objects in the scene view. It stays open while different
 * ones are tried, until something else is clicked.
 */
export function showSceneIconPicker(
  x: number,
  y: number,
  { current, choose, recolor }: SceneIconPickerOptions,
): void {
  const colorOf = (): LookColor => current()?.color ?? lastColor;
  const buttons: { button: HTMLButtonElement; isChosen: () => boolean }[] = [];
  const add = (
    title: string,
    className: string,
    content: Node | string,
    action: () => void,
    isChosen: () => boolean,
  ): HTMLButtonElement => {
    const button = h('button', {
      class: className,
      title,
      attrs: { type: 'button', 'aria-label': title },
    });
    button.append(content);
    button.addEventListener('click', () => {
      action();
      refresh();
    });
    buttons.push({ button, isChosen });
    return button;
  };
  const set = (next: SceneIcon): void => {
    lastColor = next.color;
    choose(next);
  };

  const none = add(
    'No icon',
    'scene-icon-none',
    'None',
    () => choose(null),
    () => current() === null,
  );
  const labels = LOOK_COLOR_NAMES.map((color) => {
    const label: SceneIcon = { icon: 'label', color };
    const button = add(
      `Label, ${color}`,
      'scene-icon-label',
      'Name',
      () => set(label),
      () => sameSceneIcon(current() ?? null, label),
    );
    button.style.setProperty('--look', LOOK_COLORS[color]);
    return button;
  });
  const icons = SCENE_ICONS.filter((name) => name !== 'label').map((name) =>
    add(
      name[0]!.toUpperCase() + name.slice(1),
      'scene-icon-choice',
      icon(sceneIconName(name)),
      () => set({ icon: name, color: colorOf() }),
      () => current()?.icon === name,
    ),
  );
  const colors = LOOK_COLOR_NAMES.map((color) => {
    const button = add(
      `Color ${color}`,
      'scene-icon-color',
      '',
      () => {
        lastColor = color;
        recolor(color);
      },
      () => colorOf() === color,
    );
    button.style.setProperty('--look', LOOK_COLORS[color]);
    return button;
  });

  const picker = h(
    'div',
    { class: 'menu scene-icon-picker', attrs: { role: 'dialog', 'aria-label': 'Scene icon' } },
    h('div', { class: 'scene-icon-heading' }, h('span', { text: 'Icon in the Scene view' }), none),
    h('div', { class: 'scene-icon-title', text: 'Label with the name' }),
    h('div', { class: 'scene-icon-labels' }, ...labels),
    h('div', { class: 'scene-icon-title', text: 'Icon' }),
    h('div', { class: 'scene-icon-grid' }, ...icons),
    h('div', { class: 'scene-icon-title', text: 'Color' }),
    h('div', { class: 'scene-icon-colors' }, ...colors),
  );
  const refresh = (): void => {
    picker.style.setProperty('--look', LOOK_COLORS[colorOf()]);
    for (const { button, isChosen } of buttons) {
      button.setAttribute('aria-pressed', String(isChosen()));
    }
  };
  refresh();
  showInLayer((layer) => {
    layer.appendChild(picker);
    const { width, height } = picker.getBoundingClientRect();
    picker.style.left = `${Math.max(0, Math.min(x, window.innerWidth - width - 4))}px`;
    picker.style.top = `${Math.max(0, Math.min(y, window.innerHeight - height - 4))}px`;
  });
}
