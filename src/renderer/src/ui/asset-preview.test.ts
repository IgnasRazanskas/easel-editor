// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { materialToJson } from '../../../shared/materials';
import { spriteToJson } from '../../../shared/sprites';
import { Editor } from '../core/editor';
import { AssetPreview, type PreviewRenderer } from './asset-preview';
import { InspectorPanel } from './inspector-panel';
import type { FileActions } from './project-controller';
import type { ProjectEntry } from './project-entries';
import { ProjectPanel } from './project-panel';
import { DEFAULT_VIEW, type PreviewView } from './thumbnail-renderer';

const METAL = 'Metal.material.json';

let editor: Editor;

function load(): void {
  editor = new Editor();
  const names = [METAL, 'hit.wav', 'run.png', 'run.sprite.json', 'sky.hdr', 'notes.txt'];
  const frame = { name: 'a', rect: [2, 4, 16, 8], pivot: [0.5, 0.5], border: [0, 0, 0, 0] };
  editor.library.setContents({
    scripts: [],
    assets: [{ path: 'hit.wav', type: 'audio' }],
    files: names.map((name) => ({ path: `public/${name}`, size: 1, modified: 5 })),
    documents: [
      { path: METAL, contents: materialToJson({ color: [1, 0, 0] }) },
      {
        path: 'run.sprite.json',
        contents: spriteToJson({
          texture: 'run.png',
          pixelsPerUnit: 100,
          mode: 'simple',
          frames: [frame as never],
        }),
      },
    ],
  });
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn(); // jsdom has no layout
  load();
});

describe('a preview above the type of a file', () => {
  let inspector: HTMLElement;

  beforeEach(() => {
    const panel = new ProjectPanel(editor, {} as FileActions);
    inspector = new InspectorPanel(editor, panel).element;
    document.body.replaceChildren(panel.element, inspector);
    document.querySelector<HTMLElement>('.project-folders .tree-row')!.click();
  });

  const select = (name: string): void => {
    const tiles = [...document.querySelectorAll('.asset-tile')];
    tiles.find((t) => t.textContent === name)!.dispatchEvent(new MouseEvent('click', clicked));
  };
  const clicked = { bubbles: true };
  const isAboveType = (element: Element): boolean =>
    (element.compareDocumentPosition(inspector.querySelector('.details-rows')!) &
      Node.DOCUMENT_POSITION_FOLLOWING) !==
    0;

  it('plays a sound, and keeps the player while the sound stays selected', () => {
    select('hit.wav');
    const player = inspector.querySelector('audio')!;
    expect(player.getAttribute('src')).toBe('easel-asset://project/hit.wav?v=5');
    expect(player.hasAttribute('controls')).toBe(false); // the editor draws its own
    expect(isAboveType(player)).toBe(true);

    editor.library.events.emit('changed', undefined); // the files were read again
    expect(inspector.querySelector('audio')).toBe(player);
    select('notes.txt');
    expect(inspector.querySelector('audio')).toBeNull();
  });

  it('plays, seeks and mutes a sound with its own controls', () => {
    select('hit.wav');
    const audio = inspector.querySelector('audio')!;
    const find = <T extends Element>(selector: string): T =>
      inspector.querySelector<T & HTMLElement>(`.details-audio ${selector}`)!;
    const button = (label: string): HTMLButtonElement => find(`[aria-label="${label}"]`);
    const seek = find<HTMLInputElement>('[aria-label="Seek"]');
    const time = find('.details-audio-time');
    let paused = true;
    Object.defineProperties(audio, {
      paused: { get: () => paused },
      duration: { value: 80 },
      currentTime: { value: 0, writable: true },
    });
    const emit = (type: string): boolean => audio.dispatchEvent(new Event(type));
    const start = vi.fn(() => {
      paused = false;
      emit('play');
      return Promise.resolve();
    });
    const stop = vi.fn(() => {
      paused = true;
      emit('pause');
    });
    Object.assign(audio, { play: start, pause: stop });
    emit('durationchange');
    expect(time.textContent).toBe('0:00 / 1:20');

    button('Play').click();
    button('Pause').click();
    expect(start).toHaveBeenCalledTimes(1);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(button('Play')).not.toBeNull();

    seek.value = '65';
    seek.dispatchEvent(new Event('input'));
    expect(audio.currentTime).toBe(65);
    expect(time.textContent).toBe('1:05 / 1:20');

    button('Mute').click();
    emit('volumechange');
    expect(audio.muted).toBe(true);
    expect(find<HTMLInputElement>('[aria-label="Volume"]').value).toBe('0');
    button('Unmute').click();
    expect(audio.muted).toBe(false);

    emit('error');
    expect(time.textContent).toBe('Cannot play');
    expect(seek.disabled).toBe(true);
  });

  it('repeats a sound while the repeat button is pressed, and starts without repeat', () => {
    select('hit.wav');
    const audio = inspector.querySelector<HTMLAudioElement>('audio')!;
    const repeat = inspector.querySelector<HTMLButtonElement>(
      '.details-audio [aria-label="Repeat"]',
    )!;
    expect(repeat.getAttribute('aria-pressed')).toBe('false');
    expect(audio.loop).toBe(false);

    repeat.click();
    expect(audio.loop).toBe(true);
    expect(repeat.getAttribute('aria-pressed')).toBe('true');

    repeat.click();
    expect(audio.loop).toBe(false);
    expect(repeat.getAttribute('aria-pressed')).toBe('false');
  });

  it('shows the image of a sprite with its frames, counted from the bottom', () => {
    select('run');
    const atlas = inspector.querySelector<HTMLElement>('.details-atlas')!;
    const picture = atlas.querySelector('img')!;
    expect(picture.getAttribute('src')).toBe('easel-asset://project/run.png?v=5');
    Object.defineProperties(picture, { naturalWidth: { value: 64 }, naturalHeight: { value: 32 } });
    picture.dispatchEvent(new Event('load'));
    const box = atlas.querySelector('svg rect')!;
    expect(atlas.querySelector('svg')!.getAttribute('viewBox')).toBe('0 0 64 32');
    expect(['x', 'y', 'width', 'height'].map((a) => box.getAttribute(a))).toEqual([
      '2',
      '20',
      '16',
      '8',
    ]);
    expect(isAboveType(atlas)).toBe(true);
  });
});

describe('a preview in 3D', () => {
  const views: (PreviewView | undefined)[] = [];
  const close = vi.fn();
  const open = vi.fn<PreviewRenderer['open']>();
  const material: ProjectEntry = { key: METAL, name: 'Metal', kind: 'file', path: METAL };
  let preview: AssetPreview;

  beforeEach(() => {
    views.length = 0;
    close.mockReset();
    open.mockReset().mockImplementation((source, path) => {
      source.track(() => source.library.materials.get(path));
      return Promise.resolve({
        turnable: true,
        draw: (view) => {
          views.push(view && { ...view });
          return document.createElement('canvas');
        },
        close,
      });
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    preview = new AssetPreview({ open });
  });

  const drag = (canvas: Element, button: number, dx: number, dy: number): void => {
    const at = { bubbles: true, button };
    canvas.dispatchEvent(new MouseEvent('pointerdown', at));
    canvas.dispatchEvent(new MouseEvent('pointermove', { ...at, clientX: dx, clientY: dy }));
    canvas.dispatchEvent(new MouseEvent('pointerup', at));
  };

  async function shown(): Promise<HTMLCanvasElement> {
    const element = preview.show(editor.library, material)!;
    document.body.replaceChildren(element);
    await vi.waitFor(() => expect(views.length).toBeGreaterThan(0));
    return element.querySelector('canvas')!;
  }

  it('is turned by dragging with the left button', async () => {
    const canvas = await shown();
    expect(views.at(-1)).toEqual(DEFAULT_VIEW);
    drag(canvas, 2, 100, 0);
    expect(views).toHaveLength(1);

    drag(canvas, 0, 100, 20);
    expect(views.at(-1)!.yaw).toBeCloseTo(DEFAULT_VIEW.yaw - 60);
    expect(views.at(-1)!.pitch).toBeCloseTo(DEFAULT_VIEW.pitch + 12);
    drag(canvas, 0, 0, 1000);
    expect(views.at(-1)!.pitch).toBe(89);
  });

  it('is built again when the material changes, from the same angle', async () => {
    const canvas = await shown();
    drag(canvas, 0, 100, 0);
    const turned = views.at(-1);

    editor.library.materials.change(METAL, { color: [0, 1, 0] }, editor.history);
    await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(views).toHaveLength(3));
    expect(close).toHaveBeenCalledTimes(1);
    expect(views.at(-1)).toEqual(turned);

    // Rendering the Inspector again keeps it.
    expect(preview.show(editor.library, material)!.querySelector('canvas')).toBe(canvas);
    await Promise.resolve();
    expect(open).toHaveBeenCalledTimes(2);
  });

  it('is closed when something else is selected', async () => {
    await shown();
    expect(preview.show(editor.library, undefined)).toBeUndefined();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('shows a clip on a prefab that plays it, at the chosen time', async () => {
    const files = ['Robot/Walk.anim.glb', 'Robot/Idle.anim.glb', 'Other/Jump.anim.glb'];
    const animated = (path: string, clip: string): { path: string; contents: string } => {
      const components = [{ type: 'anim', clip }];
      const objects = [{ id: `${path}-root`, name: 'Robot', parent: null, components }];
      return { path, contents: JSON.stringify({ format: 'easel-prefab', version: 1, objects }) };
    };
    editor.library.setContents({
      scripts: [],
      assets: [],
      files: files.map((name) => ({ path: `public/${name}`, size: 1, modified: 5 })),
    });
    editor.library.prefabs.load([
      animated('Elsewhere.prefab.json', files[1]!),
      animated('Robot/Robot.prefab.json', 'Robot/Run.anim.glb'),
    ]);
    const pose = vi.fn();
    const draw = (): HTMLCanvasElement => document.createElement('canvas');
    open.mockImplementation(() => Promise.resolve({ turnable: true, draw, pose, close }));
    const show = (path: string): HTMLElement | undefined =>
      preview.show(editor.library, { key: path, name: path, kind: 'file', path });

    show(files[0]!); // no prefab plays it, but one is in its folder
    await vi.waitFor(() => expect(pose).toHaveBeenLastCalledWith(0));
    const clip = { path: files[0], object: 'Robot/Robot.prefab.json-root' };
    expect(open.mock.lastCall!.slice(1)).toEqual([
      'Robot/Robot.prefab.json',
      expect.any(Array),
      clip,
    ]);
    preview.clip.timing = { duration: 2, frameRate: 30 };
    preview.clip.moveTo(1.5);
    expect(pose).toHaveBeenLastCalledWith(1.5);

    show(files[1]!);
    await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(2));
    expect(open.mock.lastCall![1]).toBe('Elsewhere.prefab.json');
    expect(show(files[2]!)).toBeUndefined();
  });

  it('is shown for textures that browsers cannot show, and prefabs', async () => {
    const sky: ProjectEntry = { key: 'sky.hdr', name: 'sky.hdr', kind: 'file', path: 'sky.hdr' };
    preview.show(editor.library, sky);
    await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    expect(open.mock.lastCall![1]).toBe('sky.hdr');

    const prefab = { id: 'gone', path: 'a.prefab.json' } as never;
    const element = preview.show(editor.library, {
      key: 'a',
      name: 'a',
      path: 'a',
      kind: 'prefab',
      prefab,
    })!;
    // The project has no such prefab any more.
    await vi.waitFor(() => expect(element.textContent).toBe('Nothing to preview'));
  });
});
