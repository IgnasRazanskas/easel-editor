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
const [PAGE, MARGIN, LETTER] = [1024, 14, 40];

let app: AppBase;
/** The letters that the browser drew. */
let drawn: string[];
/** The files that the browser loaded, and what it draws letters with. */
let loaded: string[];
const brush = { font: '', fontKerning: 'auto' };
const forget = vi.fn();

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined); // the engine's version
  const canvas = document.createElement('canvas');
  app = new Application(canvas, { graphicsDevice: new NullGraphicsDevice(canvas) });
  [drawn, loaded] = [[], []];
  forget.mockClear();
  // This has no fonts. Every letter is a square on the baseline, and a space is nothing.
  const isSpace = (letter: string): boolean => letter === ' ';
  Object.assign(brush, {
    clearRect: () => undefined,
    measureText: (letter: string) => {
      const size = isSpace(letter) ? 0 : LETTER * 2;
      const closer = letter === 'AV' && brush.fontKerning === 'normal' ? 8 : 0;
      return {
        width: LETTER * 2 * letter.length - closer,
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
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(brush as unknown as null);
  vi.stubGlobal(
    'FontFace',
    class {
      load = () => Promise.resolve(this);
    },
  );
  Object.assign(document, { fonts: { add: vi.fn(), delete: forget } });
  vi.stubGlobal('fetch', (url: string) => {
    loaded.push(url);
    const status = url.includes('Missing') ? 404 : 200;
    return Promise.resolve(new Response(new ArrayBuffer(8), { status }));
  });
});

afterEach(async () => {
  app.destroy();
  await Promise.resolve(); // the browser forgets the fonts
  Reflect.deleteProperty(document, 'fonts');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function addText(text: string, more: object = {}): Promise<Entity> {
  const assets = projectAssets(app);
  assets.fontSettings ??= {};
  const font = await assets.load('fonts/Label.ttf');
  const [screen, label] = [new Entity('Screen', app), new Entity('Label', app)];
  app.root.addChild(screen);
  addScreen(screen, {});
  screen.addChild(label);
  const data = { kind: 'text', text, font: 'fonts/Label.ttf', ...more };
  bindElementAsset(addElement(label, data), data, font);
  return label;
}
/** The types of the engine leave out the meshes of a text, one for each texture. */
type Text = { _text: { _model: { meshInstances: (MeshInstance & { mesh: Mesh })[] } } };
const meshes = (entity: Entity) => (entity.element as unknown as Text)._text._model.meshInstances;
/** How far a text reaches, in the units of its Element. */
const topOf = (entity: Entity): number => meshes(entity)[0]!.mesh.aabb.getMax().y;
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
  const edge = 127.5 + 24;
  expect(at(MARGIN)).toBeGreaterThan(edge);
  expect(at(MARGIN - 1)).toBeLessThan(edge);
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
  expect(counts).toEqual([224, 76]); // 15 by 15 fit, and the first texture has the A
  const textures = meshes(label).map(
    (mesh) => (mesh.getParameter('texture_msdfMap') as { data: Texture }).data,
  );
  expect(textures[0]).not.toBe(textures[1]);
});

it('arranges letters as the settings of the font say, also when they change', async () => {
  const change = (settings: object): void => {
    projectAssets(app).changeFontSettings({ 'fonts/Label.ttf': settings });
  };
  const pair = await addText('AV', { fontSize: 32 });
  const width = (): number => pair.element!.textWidth;
  expect(width()).toBe(2 * 20 - 2); // the font has these two closer together
  change({ kerning: false });
  await vi.waitFor(() => expect(width()).toBe(2 * 20));
  change({ letterSpacing: 0.25 });
  await vi.waitFor(() => expect(width()).toBe(2 * 20 - 2 + 8));

  const lines = await addText('A\nV', { fontSize: 32, lineHeight: 30 });
  const height = lines.element!.textHeight;
  const top = topOf(lines);
  change({ lineSpacing: 1.5 });
  await vi.waitFor(() => expect(lines.element!.textHeight).toBeCloseTo(height + 15));
  lines.element!.lineHeight = 40;
  expect(lines.element!.textHeight).toBeCloseTo(height + 30);
  lines.element!.lineHeight = 30;
  change({ verticalOffset: 0.5, weight: 1 });
  await vi.waitFor(() => expect(topOf(lines)).toBeCloseTo(top + 16));
  expect(meshes(lines)[0]!.getParameter('font_sdfIntensity')).toMatchObject({
    data: expect.closeTo(0.12 - (2 * 24) / 255) as number,
  });
  expect(drawn).toEqual(['A', 'V']); // the pictures are the same
});

it('takes letters that the font does not have from others', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined); // of the missing file
  const fallbacks = ['fonts/Missing.ttf', 'fonts/Chinese.ttf'];
  const files = projectAssets(app);
  files.fontSettings = { 'fonts/Label.ttf': { fallbacks } };
  const label = await addText('日');
  expect(loaded.map((url) => url.slice(url.indexOf('fonts/')))).toEqual([
    'fonts/Label.ttf',
    ...fallbacks,
  ]);
  const families = /(EaselFont\d+),(EaselFont\d+)$/.exec(brush.font)!;
  expect(families[1]).not.toBe(families[2]);

  drawn = [];
  files.changeFontSettings({ 'fonts/Label.ttf': { fallbacks: ['fonts/Chinese.ttf'] } });
  await new Promise((resolve) => setTimeout(resolve, 5));
  expect([loaded.length, drawn]).toEqual([3, []]); // it has them already
  files.changeFontSettings({});
  await vi.waitFor(() => expect(drawn).toEqual(['日']));
  expect(brush.font).not.toContain(',');
  expect(forget).toHaveBeenCalledOnce();
  expect(meshes(label)[0]!.mesh.primitive[0]!.count).toBe(6);
});

it('makes a text smaller until it fits', async () => {
  const auto = { fontSize: 32, autoSize: true, width: 60, height: 40, wrapLines: false };
  // Each letter is as wide as five eighths of the font size.
  const label = await addText('AAA', auto);
  expect(label.element!.fontSize).toBe(32);
  label.element!.text = 'AAAAAA';
  expect(label.element!.fontSize).toBe(16);
  label.element!.text = 'A'.repeat(60);
  expect(label.element!.fontSize).toBe(8); // the smallest, if nothing else is set
  label.element!.text = 'A';
  label.element!.maxFontSize = 20;
  expect(label.element!.fontSize).toBe(20);

  const small = await addText('AAAAAA', { ...auto, minFontSize: 50 });
  expect(small.element!.fontSize).toBe(32); // Font Size is still the largest
  const lines = { ...auto, wrapLines: true, minFontSize: 1, lineHeight: 32 };
  const wrapped = await addText('AA AA AA', { ...lines, height: 200 });
  const single = await addText('AA AA AA', { ...lines, height: 200, maxLines: 1 });
  expect(wrapped.element!.lines).toHaveLength(3);
  expect(single.element!.lines).toHaveLength(1);
  expect(single.element!.fontSize).toBeLessThan(32);
});

it('draws a soft shadow in the world with a material of its own, which plain texts do without', async () => {
  const label = await addText('AB', { shadowSoftness: 0.5 });
  const plain = await addText('AB', { shadowOffset: [1, 0] });
  const look = (entity: Entity) => {
    const mesh = meshes(entity)[0]!;
    const softness = mesh.getParameter('shadow_softness') as { data: number } | undefined;
    const material = mesh.material!;
    const isSoft = material.getDefine('SOFT_SHADOW') === true;
    return { isSoft, softness: isSoft ? softness?.data : 0, name: material.name };
  };
  const { name } = look(plain);
  expect(look(plain)).toEqual({ isSoft: false, softness: 0, name });
  expect(look(label)).toMatchObject({ isSoft: true, softness: 0.5 });
  expect(label.element!.shadowSoftness).toBe(0.5);

  // Also with new letters, a gradient, and in a clone.
  label.element!.text = 'ABBA';
  label.element!.gradient = 'vertical';
  expect(look(label)).toMatchObject({ isSoft: true, softness: 0.5 });
  const clone = label.clone();
  label.parent!.addChild(clone);
  label.element!.shadowSoftness = 2;
  expect(look(label).softness).toBe(1);
  expect(look(clone)).toMatchObject({ isSoft: true, softness: 0.5 });
  label.element!.gradient = 'none';
  expect(look(label).isSoft).toBe(true);
  label.element!.shadowSoftness = 0;
  expect(look(label)).toEqual(look(plain));
});

type Font = { data: { chars: Record<string, { width: number }> } };

it('has more room around letters for a soft shadow, and draws all shadows before the first letter', async () => {
  const label = await addText('ABA');
  const size = () => (label.element!.font as Font).data.chars['A']!.width;
  const drawnLetters = () => {
    const { mesh } = meshes(label)[0]!;
    const { base, count } = mesh.primitive[0]!;
    const indices = new Uint16Array(mesh.indexBuffer[0]!.lock() as ArrayBuffer).slice(
      base,
      base + count,
    );
    const { elements, size } = mesh.vertexBuffer.getFormat() as unknown as {
      elements: { name: string; offset: number }[];
      size: number;
    };
    const uv = elements.find(({ name }) => name === 'TEXCOORD0')!.offset;
    const data = new Float32Array(mesh.vertexBuffer.lock() as ArrayBuffer);
    return [...indices]
      .filter((_, i) => i % 6 === 0)
      .map((corner) => ({
        x: data[(corner * size) / 4]!,
        isShadow: data[(corner * size + uv) / 4]! >= 2,
      }));
  };
  frame();
  expect(size()).toBe(LETTER + 2 * MARGIN);
  const plain = drawnLetters();
  expect(plain.map(({ isShadow }) => isShadow)).toEqual([false, false, false]);

  label.element!.shadowSoftness = 1;
  frame();
  expect(size()).toBe(LETTER + 2 * 25);
  const soft = drawnLetters();
  expect(soft.map(({ isShadow }) => isShadow)).toEqual([true, true, true, false, false, false]);
  expect(soft.slice(0, 3).map(({ x }) => x)).toEqual(soft.slice(3).map(({ x }) => x));
  // The letters are where they were. Only what is around them is larger.
  expect(plain[1]!.x - plain[0]!.x).toBeCloseTo(soft[1]!.x - soft[0]!.x);

  // A text that appears letter by letter.
  label.element!.rangeStart = 1;
  label.element!.rangeEnd = 2;
  expect(drawnLetters()).toEqual([soft[1], soft[4]]);
  label.element!.shadowSoftness = 0;
  expect(drawnLetters()).toEqual([soft[4]]);
  label.element!.shadowSoftness = 1;
  label.element!.rangeEnd = 3;
  expect(drawnLetters()).toEqual([soft[1], soft[2], soft[4], soft[5]]);
});
