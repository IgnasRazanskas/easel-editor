import type { Editor } from '../core/editor';
import { h } from './dom';
import { icon } from './icons';

const LOCKED = 'UI view: locked while the game plays. The Game tab shows the UI then.';

/** The button above the scene view that shows only the UI that covers the window, or the scene again. */
export class UiViewButton {
  readonly element = h(
    'button',
    { class: 'view-option ui-view-button', attrs: { type: 'button', 'aria-label': 'UI view' } },
    icon('ui'),
    'UI',
  );
  private isLocked = false;

  /** @param onChange Tells whether the scene view shows the UI now. */
  constructor(
    private readonly editor: Editor,
    private readonly onChange: (isShown: boolean) => void,
  ) {
    this.element.addEventListener('click', () => editor.setUiView(!editor.uiView));
    editor.events.on('ui-view-changed', () => this.update());
    this.update();
  }

  /** Locks it while a running game draws what the scene view shows, which has no UI view. */
  lock(isLocked: boolean): void {
    this.isLocked = isLocked;
    this.update();
  }

  private update(): void {
    const { element, isLocked } = this;
    const isShown = this.editor.uiView && !isLocked;
    element.classList.toggle('active', isShown);
    element.setAttribute('aria-pressed', String(isShown));
    element.disabled = isLocked;
    if (isLocked) element.title = LOCKED;
    else if (isShown) element.title = 'Show the scene again';
    else element.title = 'Show only the UI that covers the window (Overlay Screens), flat';
    this.onChange(isShown);
  }
}
