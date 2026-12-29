import type { Editor } from '../core/editor';
import {
  clampUiSize,
  sizeOfAspect,
  turned,
  UI_ASPECTS,
  UI_RESOLUTIONS,
  UI_SIZE_LIMITS,
  type UiSize,
} from '../core/ui-size';
import { h } from './dom';
import { parseNumber } from './fields';
import { icon } from './icons';
import { isPressOutside } from './popovers';

interface Preset {
  button: HTMLButtonElement;
  matches: (size: UiSize) => boolean;
}

/**
 * Chooses the window that the UI view shows Overlay Screens for: an aspect ratio, a resolution or any
 * size. It is only shown with the UI view, and changes nothing in the scene.
 */
export class UiSizeControl {
  readonly element: HTMLElement;
  private readonly button: HTMLButtonElement;
  private readonly popover: HTMLElement;
  private readonly own: HTMLButtonElement;
  private readonly presets: readonly Preset[];
  private readonly width = this.createInput('Preview width');
  private readonly height = this.createInput('Preview height');

  constructor(private readonly editor: Editor) {
    this.button = h('button', {
      class: 'view-option ui-size-button',
      attrs: { type: 'button', 'aria-label': 'Preview size', 'aria-expanded': 'false' },
    });
    this.button.addEventListener('click', () => this.setOpen(this.popover.hidden !== false));

    this.own = this.createOption(() => null, 'Resolution of the Screen');
    const aspects = UI_ASPECTS.map(([name, ratio]): Preset => ({
      button: this.createOption(() => sizeOfAspect(ratio), name),
      matches: ({ width, height }) =>
        Math.abs(Math.max(width, height) / Math.min(width, height) - ratio) < 0.005,
    }));
    const resolutions = UI_RESOLUTIONS.map((size): Preset => {
      const text = h('span', { class: 'ui-size-pixels', text: `${size.width} × ${size.height}` });
      return {
        button: this.createOption(() => size, size.name, text),
        matches: (shown) => {
          const { width, height } = turned(shown, false);
          return width === size.width && height === size.height;
        },
      };
    });
    this.presets = [...aspects, ...resolutions];

    const turn = h(
      'button',
      {
        class: 'icon-button',
        title: 'Swap width and height',
        attrs: { type: 'button', 'aria-label': 'Swap width and height' },
      },
      icon('rotate'),
    );
    turn.addEventListener('click', () => {
      const { width, height } = this.shownSize();
      this.choose({ width: height, height: width });
    });

    this.popover = h(
      'div',
      {
        class: 'snap-popover ui-size-popover',
        attrs: { role: 'dialog', 'aria-label': 'Preview size' },
      },
      h('p', {
        class: 'ui-size-hint',
        text: 'Only for the Scene view. The Screen does not change.',
      }),
      this.own,
      group(
        'Aspect ratio',
        h('div', { class: 'ui-size-aspects' }, ...aspects.map((p) => p.button)),
      ),
      group('Resolution', h('div', { class: 'snap-modes' }, ...resolutions.map((p) => p.button))),
      group('Size', h('div', { class: 'ui-size-custom' }, this.width, '×', this.height, turn)),
    );
    this.popover.hidden = true;
    this.popover.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      this.setOpen(false);
      this.button.focus();
    });
    document.addEventListener(
      'pointerdown',
      (e) => {
        if (!this.popover.hidden && isPressOutside(e, this.popover, this.button))
          this.setOpen(false);
      },
      { capture: true },
    );
    this.element = h('div', { class: 'ui-size-control' }, this.button, this.popover);
    editor.events.on('ui-size-changed', () => this.update());
    this.show(false);
    this.update();
  }

  /** Shows it with the UI view only. */
  show(isShown: boolean): void {
    this.element.hidden = !isShown;
    if (!isShown) this.setOpen(false);
  }

  private createOption(
    size: () => UiSize | null,
    ...content: (string | HTMLElement)[]
  ): HTMLButtonElement {
    const button = h('button', { class: 'ui-size-option', attrs: { type: 'button' } }, ...content);
    button.addEventListener('click', () => {
      const chosen = size();
      const { width, height } = this.shownSize();
      this.choose(chosen && turned(chosen, height > width));
    });
    return button;
  }

  private createInput(label: string): HTMLInputElement {
    const { min, max } = UI_SIZE_LIMITS;
    const input = h('input', {
      class: 'number-input',
      title: `From ${min} to ${max} pixels`,
      attrs: { type: 'text', inputmode: 'numeric', spellcheck: 'false', 'aria-label': label },
    });
    input.addEventListener('focus', () => input.select());
    input.addEventListener('change', () => {
      const [width, height] = [parseNumber(this.width.value), parseNumber(this.height.value)];
      if (width !== null && height !== null) this.choose({ width, height });
      this.update();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') input.blur();
    });
    return input;
  }

  /** The size that is previewed, or else that of the Screen on top. */
  private shownSize(): UiSize {
    const { editor } = this;
    if (editor.uiSize) return editor.uiSize;
    const resolution = editor.uiParent()?.getComponentByType('screen')?.getProperty('resolution');
    const [width, height] = (resolution as [number, number] | undefined) ?? [1280, 720];
    return { width, height };
  }

  private choose(size: UiSize | null): void {
    const { editor } = this;
    editor.setUiSize(size && clampUiSize(size));
    // All of it, whatever its shape was before.
    editor.frame(editor.shownOverlays());
  }

  private setOpen(open: boolean): void {
    this.popover.hidden = !open;
    this.button.setAttribute('aria-expanded', String(open));
    if (open) this.update();
  }

  private update(): void {
    const { uiSize } = this.editor;
    const text = uiSize ? `${uiSize.width} × ${uiSize.height}` : 'Preview';
    this.button.replaceChildren(h('span', { text }), icon('caretDown'));
    this.button.classList.toggle('active', uiSize !== null);
    this.button.title = uiSize
      ? `The UI is shown for a window of ${text}. Click to choose another size`
      : 'See the UI in windows of other shapes and sizes, without changing the Screen';
    this.own.setAttribute('aria-pressed', String(uiSize === null));
    for (const { button, matches } of this.presets) {
      button.setAttribute('aria-pressed', String(uiSize !== null && matches(uiSize)));
    }
    const { width, height } = this.shownSize();
    this.width.value = String(width);
    this.height.value = String(height);
  }
}

function group(title: string, content: HTMLElement): HTMLElement {
  return h(
    'fieldset',
    { class: 'snap-group' },
    h('legend', { class: 'snap-group-title', text: title }),
    content,
  );
}
