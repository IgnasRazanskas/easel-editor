import { eventNameProblem, type AnimEvent } from '../../../shared/anim-events';
import { assetUrl } from '../../../shared/asset-url';
import type { Editor } from '../core/editor';
import { button, iconButton, nameInput, row } from './anim-graph-parts';
import { formatNumber, h } from './dom';
import { fieldGroup, parseNumber, type Field } from './fields';
import type { OpenClip } from './open-clip';
import { startPointerDrag } from './pointer-drag';

/** In frames. Times are saved with four decimals, so a frame is not found exactly. */
const TOLERANCE = 0.02;
/** How far the pointer can move in a click, in pixels. */
const CLICK_TOLERANCE = 3;

/**
 * Inspector fields for the events of an animation clip: a timeline to choose a frame and to move events
 * on, and a list with the frame and the name of each. They are saved with Save, like the scene.
 */
export function clipEventFields(editor: Editor, path: string, clip: OpenClip): Field[] {
  const { library, history } = editor;
  clip.open(path, assetUrl(path, library.fileVersion(path) ?? ''));

  const events = (): readonly AnimEvent[] => library.animEvents[path] ?? [];
  const change = (label: string, list: readonly AnimEvent[]): void =>
    history.transact(label, () => library.changeAnimEvents(path, list, history));
  const replace = (label: string, index: number, values: Partial<AnimEvent>): void => {
    const event = events()[index];
    if (event) change(label, events().with(index, { ...event, ...values }));
  };

  // The end of a clip counts as a frame, also if it is between two.
  const duration = (): number => clip.timing?.duration ?? 0;
  const frameRate = (): number => clip.timing?.frameRate ?? 1;
  const lastFrame = (): number => Math.ceil(duration() * frameRate() - TOLERANCE);
  const timeOf = (frame: number): number => Math.min(frame / frameRate(), duration());
  const frameOf = (time: number): number => {
    if (Math.abs(time - duration()) * frameRate() < TOLERANCE) return lastFrame();
    const frame = time * frameRate();
    const whole = Math.round(frame);
    return Math.abs(frame - whole) < TOLERANCE ? whole : Number(frame.toFixed(2));
  };

  const seek = h('input', {
    class: 'clip-seek',
    attrs: { type: 'range', min: '0', step: '1', 'aria-label': 'Shown Frame' },
  });
  seek.addEventListener('input', () => clip.moveTo(timeOf(Number(seek.value))));

  const markers = h('div', { class: 'clip-markers' });
  const addMarker = (index: number): void => {
    const marker = h('button', { class: 'clip-marker', attrs: { type: 'button' } });
    const show = (): void => clip.moveTo(events()[index]?.time ?? 0);
    marker.addEventListener('click', (e) => {
      if (e.detail === 0) show(); // with the keyboard
    });
    marker.addEventListener('pointerdown', (e) => {
      const event = events()[index];
      if (e.button !== 0 || !event) return;
      e.preventDefault();
      show();
      const others = events().filter((_, i) => i !== index);
      const framesPerPixel = lastFrame() / (markers.getBoundingClientRect().width || 1);
      const first = frameOf(event.time);
      let moved = 0;
      let isDragged = false;
      history.begin('Move Event');
      startPointerDrag(marker, e, {
        move: (dx) => {
          moved += dx;
          isDragged ||= Math.abs(moved) > CLICK_TOLERANCE;
          if (!isDragged) return;
          const wanted = Math.round(first + moved * framesPerPixel);
          const frame = Math.max(0, Math.min(lastFrame(), wanted));
          // Events are in the order of their times, so its index can be another one now.
          const time = timeOf(frame);
          library.changeAnimEvents(path, [...others, { ...event, time }], history);
          clip.moveTo(time);
        },
        end: () => history.end(),
      });
    });
    markers.append(marker);
  };

  const position = h('span', { class: 'clip-position' });
  const add = button('Add Event', () => {
    const { time } = clip;
    const name = (events().findLast((event) => event.time <= time) ?? events()[0])?.name;
    change('Add Event', [...events(), { time, name: name ?? 'event' }]);
    // The last one at this frame, because events at the same time stay in their order.
    const index = events().findLastIndex((event) => frameOf(event.time) === frameOf(time));
    list.children[index]?.querySelector<HTMLInputElement>('.clip-event-name')?.focus();
  });

  const list = h('div', { class: 'clip-event-list' });
  const rows: Field[] = [];
  const addRow = (index: number): void => {
    const number = String(index + 1);
    const frame = nameInput(
      `Frame of Event ${number}`,
      () => formatNumber(frameOf(events()[index]?.time ?? 0)),
      (text) => {
        const value = parseNumber(text);
        const isInClip = value !== null && value >= 0 && value <= lastFrame();
        return isInClip ? null : `Enter a frame from 0 to ${lastFrame()}, the end of the clip.`;
      },
      (text) => {
        const time = timeOf(parseNumber(text) ?? 0);
        replace('Move Event', index, { time });
        clip.moveTo(time);
      },
    );
    const name = nameInput(
      `Name of Event ${number}`,
      () => events()[index]?.name ?? '',
      eventNameProblem,
      (text) => replace('Rename Event', index, { name: text }),
    );
    name.input.classList.add('clip-event-name');
    const remove = iconButton('minus', `Remove Event ${number}`, () =>
      change('Remove Event', events().toSpliced(index, 1)),
    );
    const field = row('clip-event', [frame, name], remove);
    rows.push(field);
    list.append(field.element);
  };

  const timeline = h('div', { class: 'clip-timeline' }, markers, seek);
  const bar = h('div', { class: 'clip-bar' }, position, add);
  const body = h('div', {}, timeline, bar, list);
  const problem = h('div', { class: 'graph-note' });

  const refresh = (): void => {
    const { timing } = clip;
    body.hidden = !timing;
    problem.hidden = Boolean(timing);
    problem.textContent =
      timing === null ? 'This clip cannot be read, so it cannot have events.' : 'Reading the clip…';
    const count = events().length;
    while (rows.length > count) {
      rows.pop();
      list.lastElementChild?.remove();
      markers.lastElementChild?.remove();
    }
    while (rows.length < count) {
      addMarker(rows.length);
      addRow(rows.length);
    }
    for (const field of rows) field.refresh();
    const last = lastFrame();
    const partOf = (frame: number): string => `${last > 0 ? Math.min(1, frame / last) * 100 : 0}%`;
    for (const [i, { time, name }] of events().entries()) {
      const marker = markers.children[i] as HTMLElement;
      const frame = frameOf(time);
      marker.style.left = partOf(frame);
      marker.title = `${name}, frame ${formatNumber(frame)}`;
      marker.setAttribute('aria-label', marker.title);
    }
    const shown = frameOf(clip.time);
    seek.max = String(last);
    seek.value = String(shown);
    seek.style.setProperty('--fill', partOf(shown));
    const seconds = formatNumber(Number(clip.time.toFixed(3)));
    position.textContent = `Frame ${formatNumber(shown)} of ${last} (${seconds} s)`;
    position.title = `${frameRate()} frames per second`;
  };
  clip.onChanged = refresh;
  refresh();
  return [{ element: fieldGroup('Events', problem, body), refresh }];
}
