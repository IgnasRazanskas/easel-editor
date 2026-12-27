import { h } from './dom';
import type { EditorPlay } from './editor-play';
import { icon, type IconName } from './icons';

const START =
  'Play in Editor: runs the game in the Game tab (Ctrl+Shift+P).\n' +
  'Big scenes can run slower in the editor than in the finished game.';

/** The buttons of Play in Editor in the toolbar: start and stop, pause, and a single frame. */
export function editorPlayButtons(play: EditorPlay): HTMLElement {
  const button = (name: string, picture: IconName, action: () => void): HTMLButtonElement => {
    const attrs = { type: 'button', 'aria-label': name };
    const element = h('button', { class: 'tool-button', title: name, attrs }, icon(picture));
    element.addEventListener('click', action);
    return element;
  };
  const start = button('Play in Editor', 'playInEditor', () => play.toggle());
  const pause = button('Pause', 'pause', () => play.setPaused(!play.isPaused));
  const step = button('Step', 'step', () => play.step());
  step.title = 'Run one frame, and pause';

  const update = (): void => {
    const { state, isPaused } = play;
    const isOn = state !== 'stopped';
    start.title = isOn ? 'Stop the game (Ctrl+Shift+P)' : START;
    start.setAttribute('aria-busy', String(state === 'starting'));
    for (const [element, isLit] of [
      [start, isOn],
      [pause, isPaused],
    ] as const) {
      element.classList.toggle('playing', isLit);
      element.setAttribute('aria-pressed', String(isLit));
    }
    pause.title = isPaused ? 'Go on' : 'Pause';
    pause.disabled = step.disabled = state !== 'playing';
  };
  play.events.on('changed', update);
  update();
  return h('div', { class: 'tool-group editor-play' }, start, pause, step);
}
