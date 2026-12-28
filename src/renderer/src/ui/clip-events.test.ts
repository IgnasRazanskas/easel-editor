// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AnimEvent } from '../../../shared/anim-events';
import { clipGlb } from '../../../shared/models/test-model';
import { Editor } from '../core/editor';
import { InspectorPanel } from './inspector-panel';
import type { FileActions } from './project-controller';
import { ProjectPanel } from './project-panel';

const WALK = 'Walk.anim.glb';

let editor: Editor;
let inspector: HTMLElement;

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn(); // jsdom has no layout
  vi.stubGlobal('fetch', (url: string) =>
    Promise.resolve(
      new Response(url.includes('Broken') ? 'nothing' : (clipGlb([0, 1 / 30, 1]) as BodyInit)),
    ),
  );
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  editor = new Editor();
  editor.library.setContents({
    scripts: [],
    assets: [],
    files: [WALK, 'Broken.anim.glb'].map((name) => ({
      path: `public/${name}`,
      size: 1,
      modified: 5,
    })),
  });
  const panel = new ProjectPanel(editor, {} as FileActions);
  inspector = new InspectorPanel(editor, panel).element;
  document.body.replaceChildren(panel.element, inspector);
  document.querySelector<HTMLElement>('.project-folders .tree-row')!.click();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const select = (name: string): void => {
  const tiles = [...document.querySelectorAll('.asset-tile')];
  tiles
    .find((tile) => tile.textContent === name)!
    .dispatchEvent(new MouseEvent('click', { bubbles: true }));
};
const find = <T extends HTMLElement = HTMLInputElement>(selector: string): T =>
  inspector.querySelector<T>(selector)!;
const field = (label: string): HTMLInputElement => find(`[aria-label="${label}"]`);
const events = (): readonly AnimEvent[] => editor.library.animEvents[WALK] ?? [];
const markers = (): HTMLElement[] => [...inspector.querySelectorAll<HTMLElement>('.clip-marker')];

async function openWalk(): Promise<void> {
  select('Walk');
  await vi.waitFor(() => expect(find('.clip-position').textContent).toBe('Frame 0 of 30 (0 s)'));
}

function showFrame(frame: number): void {
  field('Shown Frame').value = String(frame);
  field('Shown Frame').dispatchEvent(new Event('input'));
}

function type(label: string, value: string): void {
  field(label).focus();
  field(label).value = value;
  field(label).blur();
}

it('adds, renames, moves and removes events, which can be undone', async () => {
  await openWalk();
  showFrame(8);
  expect(find('.clip-position').textContent).toBe('Frame 8 of 30 (0.267 s)');
  find<HTMLButtonElement>('.clip-bar .list-add').click();
  expect(events()).toEqual([{ time: 0.2667, name: 'event' }]);
  expect(document.activeElement).toBe(field('Name of Event 1'));
  type('Name of Event 1', 'footstep');
  showFrame(23);
  find<HTMLButtonElement>('.clip-bar .list-add').click();
  expect(events()).toEqual([
    { time: 0.2667, name: 'footstep' },
    { time: 0.7667, name: 'footstep' },
  ]);
  expect(field('Frame of Event 2').value).toBe('23');

  // Moved in front of the other one, it is the first.
  type('Frame of Event 2', '3');
  type('Name of Event 1', 'start');
  expect(events()).toEqual([
    { time: 0.1, name: 'start' },
    { time: 0.2667, name: 'footstep' },
  ]);
  for (const wrong of ['31', '-1', 'x']) type('Frame of Event 1', wrong);
  type('Name of Event 1', 'set_speed');
  expect(events()[0]).toEqual({ time: 0.1, name: 'start' });
  expect(field('Name of Event 1').value).toBe('start');

  find<HTMLButtonElement>('[aria-label="Remove Event 1"]').click();
  expect(events()).toEqual([{ time: 0.2667, name: 'footstep' }]);
  editor.undo();
  expect(markers().map((marker) => marker.title)).toEqual(['start, frame 3', 'footstep, frame 8']);
  for (let i = 0; i < 5; i++) editor.undo();
  expect(events()).toEqual([]);
  expect(editor.document.dirty).toBe(false); // it is no part of the scene
});

it('moves an event by dragging its marker, in one step', async () => {
  const before = [
    { time: 0.2, name: 'a' },
    { time: 0.5, name: 'b' },
  ];
  editor.library.changeAnimEvents(WALK, before, editor.history);
  editor.history.flush();
  await openWalk();
  vi.spyOn(find('.clip-markers'), 'getBoundingClientRect').mockReturnValue({
    width: 300,
  } as DOMRect);
  const pointer = (name: string, clientX: number): void => {
    const target = name === 'pointerdown' ? markers()[0]! : document;
    target.dispatchEvent(new MouseEvent(name, { bubbles: true, button: 0, clientX }));
  };
  pointer('pointerdown', 60);
  pointer('pointermove', 62);
  expect(events()).toEqual(before); // as in a click
  expect(field('Shown Frame').value).toBe('6');
  for (const x of [100, 180, 242]) pointer('pointermove', x);
  pointer('pointerup', 242);
  expect(events()).toEqual([
    { time: 0.5, name: 'b' },
    { time: 0.8, name: 'a' },
  ]);
  expect(field('Shown Frame').value).toBe('24');
  expect(markers()[1]!.style.left).toBe('80%');
  editor.undo();
  expect(events()).toEqual(before);
});

it('says that a clip cannot be read', async () => {
  select('Broken');
  await vi.waitFor(() => expect(inspector.textContent).toContain('This clip cannot be read'));
  expect(find('.clip-timeline').closest('[hidden]')).not.toBeNull();
});
