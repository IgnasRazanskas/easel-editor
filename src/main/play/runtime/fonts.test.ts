// @vitest-environment jsdom
import {
  type AppBase,
  Application,
  Entity,
  type Mesh,
  type MeshInstance,
  NullGraphicsDevice,
  type Texture,
} from 'playcanvas';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { projectAssets } from '../../projects/template/src/easel/load-assets.js';
import {
  addElement,
  addScreen,
  bindElementAsset,
} from '../../projects/template/src/easel/world-ui.js';

/** The sizes that `fonts.js` uses: of a page, of the empty room around a letter, and of a letter here. */
const [PAGE, MARGIN, LETTER] = [1024, 12, 40];

let app: AppBase;
/** The letters that the browser drew. */
let drawn: string[];

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined); // the engine's version
  const canvas = document.createElement('canvas');
  app = new Application(canvas, { graphicsDevice: new NullGraphicsDevice(canvas) });
  drawn = [];
  // This has no fonts. Every letter is a square on the baseline, and a space is nothing.
  const isSpace = (letter: string): boolean => letter === ' ';
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    clearRect: () => undefined,
    measureText: (letter: string) => {
      const size = isSpace(letter) ? 0 : LETTER * 2;
      return {
        width: LETTER * 2,
        actualBoundingBoxLeft: 0,
        actualBoundingBoxRight: size,
        actualBoundingBoxAscent: size,
        actualBoundingBoxDescent: 0,
      };
    },
    fillText: (letter: string) => drawn.push(letter),
    getImageData: (_x: number, _y: number, side: number) => {
      const data = new Uint8ClampedArray(side * side * 4);
      const isIn = (at: number): boolean => at >= MARGIN * 2 && at < (MARGIN + LETTER) * 2;
      for (let i = 0; i < side * side; i++) {
        if (isIn(i % side) && isIn(Math.floor(i / side))) data[i * 4 + 3] = 255;
      }
      return { data };
    },
  } as unknown as null);
  vi.stubGlobal(
    'FontFace',
    class {
      load = () => Promise.resolve(this);
    },
  );
  Object.assign(document, { fonts: { add: vi.fn(), delete: vi.fn() } });
  vi.stubGlobal('fetch', () => Promise.resolve(new Response(new ArrayBuffer(8))));
});

afterEach(() => {
  app.destroy();
  Reflect.deleteProperty(document, 'fonts');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function addText(text: string): Promise<Entity> {
  const font = await projectAssets(app).load('fonts/Label.ttf');
  const [screen, label] = [new Entity('Screen', app), new Entity('Label', app)];
  app.root.addChild(screen);
  addScreen(screen, {});
  screen.addChild(label);
  const data = { kind: 'text', text, font: 'fonts/Label.ttf' };
  bindElementAsset(addElement(label, data), data, font);
  return label;
}
/** The types of the engine leave out the meshes of a text, one for each texture. */
type Text = { _text: { _model: { meshInstances: (MeshInstance & { mesh: Mesh })[] } } };
const meshes = (entity: Entity) => (entity.element as unknown as Text)._text._model.meshInstances;
const frame = (count = 1): void => {
  for (let i = 0; i < count; i++) {
    app.update(1 / 60);
    app.fire('prerender');
    app.fire('frameend');
  }
};

it('draws a letter once, when a text needs it or bit by bit, as distances from its outline', async () => {
  const label = await addText('ABBA');
  expect(drawn).toEqual(['A', 'B']);
  const [mesh] = meshes(label);
  expect(mesh!.mesh.primitive[0]!.count).toBe(4 * 6);
  const { data } = mesh!.getParameter('texture_msdfMap') as { data: Texture };
  const pixels = data.lock() as Uint8Array;
  const at = (x: number): number => pixels[(MARGIN + LETTER / 2) * PAGE + x]!;
  expect(at(MARGIN + LETTER / 2)).toBe(255); // as far inside as it counts
  expect(at(MARGIN + 4) - at(MARGIN + 3)).toBeCloseTo(255 / 32, -1);
  expect(at(MARGIN)).toBeGreaterThan(127);
  expect(at(MARGIN - 1)).toBeLessThan(128);
  expect(at(0)).toBeGreaterThan(0); // room for the largest outline and shadow

  // A script writes something new. No other text has asked for these letters.
  label.element!.text = 'AŽ日';
  expect(drawn).toEqual(['A', 'B', 'Ž', '日']);
  expect(meshes(label)[0]!.mesh.primitive[0]!.count).toBe(3 * 6);
  frame(100);
  expect(drawn).toHaveLength(94 + 2); // ASCII without the space
  expect(new Set(drawn).size).toBe(drawn.length);
});

it('makes another texture when one is full, also while the game runs', async () => {
  const label = await addText('A');
  const letters = Array.from({ length: 300 }, (_, i) => String.fromCharCode(0x4e00 + i)).join('');
  label.element!.text = letters;
  frame();
  const counts = meshes(label).map(({ mesh }) => mesh.primitive[0]!.count / 6);
  expect(counts).toEqual([255, 45]); // 16 by 16 fit, and the first texture has the A
  const textures = meshes(label).map(
    (mesh) => (mesh.getParameter('texture_msdfMap') as { data: Texture }).data,
  );
  expect(textures[0]).not.toBe(textures[1]);
});
