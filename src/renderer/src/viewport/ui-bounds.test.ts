// @vitest-environment jsdom
import {
  Application,
  Entity,
  NullGraphicsDevice,
  Ray,
  Vec3 as PcVec3,
  type AppBase,
} from 'playcanvas';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WorldUiComponent } from '../core/components/world-ui';
import { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import type { Vec3 } from '../core/math';
import { SceneSync } from './scene-sync';
import {
  elementCorners,
  elementsIn,
  framedCorners,
  graphicCorners,
  pickElement,
  screenCorners,
  screensOf,
  selectedBy,
  type Corners,
} from './ui-bounds';

let app: AppBase;
let editor: Editor;
let sync: SceneSync;

beforeEach(() => {
  const canvas = document.createElement('canvas');
  app = new Application(canvas, { graphicsDevice: new NullGraphicsDevice(canvas) });
  editor = new Editor();
  const root = new Entity('Scene');
  app.root.addChild(root);
  sync = new SceneSync(root, null, (object) => editor.isHiddenInView(object));
  sync.setScene(editor.scene);
});

afterEach(() => {
  sync.dispose();
  app.destroy();
});

/** A screen of 320 by 180 units, which is 3.2 by 1.8 world units around the origin. */
function screen(): GameObject {
  const object = editor.createEmpty();
  object.transform.setScale([0.01, 0.01, 0.01]);
  editor.addComponent(object, new WorldUiComponent('screen'));
  return object;
}

function element(parent: GameObject, properties: Record<string, unknown> = {}): GameObject {
  const object = editor.createEmpty({ parent });
  const source = new WorldUiComponent('element');
  source.setProperties(properties);
  editor.addComponent(object, source);
  return object;
}

/** Looks straight at the screen, at the given world units from its middle. */
const rayAt = (x: number, y: number): Ray => new Ray(new PcVec3(x, y, 10), new PcVec3(0, 0, -1));

/** What a click there would select, with the draw order the engine gave the Elements. */
function pickAt(x: number, y: number): GameObject | null {
  // The engine orders the Elements of a screen before it draws.
  app.fire('prerender');
  return pickElement(rayAt(x, y), sync.elements())?.object ?? null;
}

const rounded = (corners: Corners | null): number[][] =>
  (corners ?? []).map((c) => [c.x, c.y].map((v) => Math.round(v * 1000) / 1000 || 0));

describe('elementCorners', () => {
  it('follows the anchor, pivot, position and the scale of the screen', () => {
    const image = element(screen(), {
      width: 100,
      height: 50,
      anchor: [0, 0, 0, 0],
      pivot: [0, 0],
    });
    image.transform.setPosition([10, 20, 0]);
    expect(rounded(elementCorners(sync.entityFor(image)!))).toEqual([
      [-1.5, -0.7],
      [-0.5, -0.7],
      [-0.5, -0.2],
      [-1.5, -0.2],
    ]);
  });
});

describe('screenCorners', () => {
  it('is the rectangle an Element fills that is stretched over the Screen', () => {
    const sign = screen();
    sign.transform.setPosition([1, 2, 3]);
    sign.transform.setRotation([10, 30, 0]);
    const fill = element(sign, { anchor: [0, 0, 1, 1] });
    expect(rounded(screenCorners(sync.entityFor(sign)!))).toEqual(
      rounded(elementCorners(sync.entityFor(fill)!)),
    );
  });

  it('follows the resolution without building the Screen anew', () => {
    const sign = screen();
    const fill = element(sign, { anchor: [0, 0, 1, 1] });
    const entity = sync.entityFor(sign)!;
    const component = entity.screen;
    sign.getComponentByType('screen')!.setProperties({ resolution: [400, 100], priority: 3 });
    expect(entity.screen).toBe(component);
    expect(entity.screen?.priority).toBe(3);
    const expected = [
      [-2, -0.5],
      [2, -0.5],
      [2, 0.5],
      [-2, 0.5],
    ];
    expect(rounded(screenCorners(entity))).toEqual(expected);
    expect(rounded(elementCorners(sync.entityFor(fill)!))).toEqual(expected);
  });

  it('is null without a Screen', () => {
    expect(screenCorners(sync.entityFor(editor.createEmpty())!)).toBeNull();
  });
});

describe('framedCorners', () => {
  /** The middle and size of the box around what framing these objects takes in. */
  const framed = (...objects: GameObject[]): number[] => {
    const entities = objects.flatMap((o) => [...o.walk()]).map((o) => sync.entityFor(o)!);
    const points = framedCorners(new Set(entities));
    const range = (axis: 'x' | 'y'): [number, number] => {
      const values = points.map((p) => p[axis]);
      return [Math.min(...values), Math.max(...values)];
    };
    const [left, right] = range('x');
    const [bottom, top] = range('y');
    return [(left + right) / 2, (bottom + top) / 2, right - left, top - bottom].map(
      (v) => Math.round(v * 1000) / 1000 || 0,
    );
  };

  it('is centred on a text where it is now, also without a font', () => {
    const text = element(screen(), { kind: 'text', width: 100, height: 40 });
    expect(framed(text)).toEqual([0, 0, 1, 0.4]);
    text.transform.setPosition([-60, 20, 0]);
    expect(framed(text)).toEqual([-0.6, 0.2, 1, 0.4]);
  });

  it('takes in the whole Screen, not only what is on it', () => {
    const sign = screen();
    element(sign, { width: 40, height: 40, anchor: [1, 1, 1, 1], pivot: [1, 1] });
    expect(framed(sign)).toEqual([0, 0, 3.2, 1.8]);
  });

  it('leaves out what a framed mask cuts off', () => {
    const mask = element(screen(), { width: 100, height: 100, mask: true });
    const content = element(mask, { width: 100, height: 300 });
    expect(framed(mask)).toEqual([0, 0, 1, 1]);
    // Framed on its own, the content is shown whole.
    expect(framed(content)).toEqual([0, 0, 1, 3]);
  });
});

describe('screensOf', () => {
  it('tells a selected Screen from the one around the selection', () => {
    const sign = screen();
    const panel = element(sign);
    const holder = editor.createEmpty({ parent: panel });
    const other = screen();
    expect([...screensOf([holder, other])]).toEqual([
      [sign, false],
      [other, true],
    ]);
    expect(screensOf([holder, sign]).get(sign)).toBe(true);
    expect(screensOf([sign, holder]).get(sign)).toBe(true);
    expect(screensOf([editor.createEmpty()]).size).toBe(0);
  });
});

describe('pickElement', () => {
  it('takes the Element that is drawn last where several overlap', () => {
    const sign = screen();
    const panel = element(sign, { width: 200, height: 120 });
    const image = element(panel, { width: 40, height: 40 });
    expect(pickAt(0, 0)).toBe(image);
    expect(pickAt(0.5, 0)).toBe(panel);
    expect(pickAt(1.2, 0)).toBeNull();
  });

  it('passes through groups, transparent and switched off Elements', () => {
    const sign = screen();
    const panel = element(sign);
    element(sign, { kind: 'group' });
    element(sign, { color: [1, 1, 1, 0] });
    const off = element(sign);
    editor.setEnabled([off], false);
    const hidden = element(sign);
    editor.setHidden([hidden], true);
    sync.refreshVisibility();
    expect(pickAt(0, 0)).toBe(panel);
  });

  it('hits a transparent Element with a border or a gradient that is not', () => {
    const frame = element(screen(), { color: [1, 1, 1, 0] });
    const pickWith = (properties: Record<string, unknown>) => {
      frame.getComponentByType('element')!.setProperties(properties);
      return pickAt(0, 0);
    };
    expect(pickWith({ borderWidth: 2 })).toBe(frame);
    expect(pickWith({ borderColor: [0, 0, 0, 0] })).toBeNull();
    expect(pickWith({ gradient: 'vertical' })).toBe(frame);
  });

  it('leaves out what a mask cuts off', () => {
    const mask = element(screen(), { width: 100, height: 100, mask: true });
    const content = element(mask, { width: 100, height: 300 });
    expect(pickAt(0, 0)).toBe(content);
    expect(pickAt(0, 1)).toBeNull();
  });

  it('does not hit what is behind the start of the ray', () => {
    element(screen());
    const away = new Ray(new PcVec3(0, 0, 10), new PcVec3(0, 0, 1));
    expect(pickElement(away, sync.elements())).toBeNull();
  });

  it('gives how far along the ray the Element is', () => {
    element(screen());
    expect(pickElement(rayAt(0, 0), sync.elements())?.distance).toBeCloseTo(10);
  });
});

describe('a box over Elements', () => {
  /** Looks straight at the screen from 10 units away: 100 pixels for a unit, from its middle. */
  const flat = {
    near: 0.1,
    project: ([x, y, z]: Readonly<Vec3>) => ({ x: x * 100, y: -y * 100, depth: 10 - z }),
  };
  const box = (x: number, y: number, width: number, height: number, isAlone = true) => {
    app.fire('prerender');
    const touched = elementsIn({ x, y, width, height }, sync.elements(), flat);
    return selectedBy(touched, isAlone);
  };

  it('takes an Element that it touches, without what is inside of that', () => {
    const panel = element(screen(), { width: 200, height: 120 });
    element(panel, { width: 40, height: 40 });
    expect(box(-150, -80, 100, 100)).toEqual([panel]);
    expect(box(-150, -80, 40, 200)).toEqual([]);
    expect(box(-150, 0, 100, 0)).toEqual([panel]);
  });

  it('takes what is on a panel, and the panel only if nothing else is there', () => {
    const panel = element(screen(), { width: 200, height: 120 });
    const left = element(panel, { width: 40, height: 40 });
    left.transform.setPosition([-60, 0, 0]);
    const right = element(panel, { width: 40, height: 40 });
    right.transform.setPosition([60, 0, 0]);
    expect(box(-90, -30, 180, 60)).toEqual([left, right]);
    expect(box(-90, -30, 60, 60)).toEqual([left]);
    expect(box(-20, -20, 40, 40)).toEqual([panel]);
    expect(box(-20, -20, 40, 40, false)).toEqual([]);
  });

  it('leaves out what a mask cuts off, and what is behind the camera', () => {
    const mask = element(screen(), { width: 100, height: 100, mask: true });
    const content = element(mask, { width: 40, height: 300 });
    expect(box(-10, 80, 60, 60)).toEqual([]);
    expect(box(-30, -40, 60, 60)).toEqual([content]);
    const behind = element(screen(), { width: 40, height: 40 });
    behind.transform.setPosition([110, 0, 2000]);
    expect(box(80, -40, 80, 80)).toEqual([]);
  });
});

describe('graphicCorners', () => {
  it('is the block of the text, placed by the alignment, and null without any', () => {
    const text = element(screen(), { kind: 'text', width: 100, height: 40, alignment: [0, 1] });
    const entity = sync.entityFor(text)!;
    expect(graphicCorners(entity)).toBeNull();
    // Without a font the engine measures nothing, so stand in for the size of the block.
    Object.defineProperties(entity.element!, {
      textWidth: { value: 60 },
      textHeight: { value: 20 },
    });
    expect(rounded(graphicCorners(entity))).toEqual([
      [-0.5, 0],
      [0.1, 0],
      [0.1, 0.2],
      [-0.5, 0.2],
    ]);
  });
});
