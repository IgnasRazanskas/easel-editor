import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isConditionMet, type ScriptAttribute } from '../../shared/scripts';
import { collectScripts, indexScriptFile, type ScriptCollection } from './script-parser';

function parse(files: Record<string, string>): ScriptCollection {
  return collectScripts(Object.entries(files).map(([path, text]) => indexScriptFile(path, text)));
}

/** Attributes of the only script in `files`, by name. */
function attributesOf(files: Record<string, string>): Map<string, ScriptAttribute> {
  const { scripts, problems } = parse(files);
  expect(problems).toEqual([]);
  expect(scripts).toHaveLength(1);
  return new Map(scripts[0]!.attributes.map((a) => [a.name, a]));
}

describe('script classes', () => {
  it('distinguishes individual curves, sets and lists without running the script', () => {
    const fields = attributesOf({
      'src/scripts/fire.ts': `
      import { Script, Curve, CurveSet as Tracks } from 'playcanvas';
      class Fire extends Script {
        /** @attribute */
        size = new Curve([0, -2, 1, 4]);
        /** @attribute */
        wind = new Tracks([0, 0], [1, 2]);
        /** @attribute */
        scale = [new Curve([0, 1])];
        /** @attribute */
        other: Tracks = buildCurve();
        /** @attribute */
        broken = new Curve([0, 1, 2]);
      }`,
    });
    expect(fields.get('size')?.default).toEqual({ type: 1, keys: [0, -2, 1, 4] });
    expect(fields.get('wind')).toMatchObject({
      type: 'curve',
      curveSet: true,
      default: {
        type: 1,
        keys: [
          [0, 0],
          [1, 2],
        ],
      },
    });
    expect(fields.get('scale')).toMatchObject({
      array: true,
      default: [{ type: 1, keys: [0, 1] }],
    });
    expect(fields.get('other')).toMatchObject({ curveSet: true, default: null });
    expect(fields.get('broken')?.default).toBeNull();
  });

  it('reads attributes from JSDoc tags and initial values', () => {
    const attributes = attributesOf({
      'src/scripts/player.mjs': `
        import { Script, Vec3, Color, Entity } from 'playcanvas';
        const WALK = 2;
        const SETTINGS = { friction: 0.5, gravity: 9 };
        export class Player extends Script {
          static scriptName = 'playerController';

          /**
           * How fast the player moves.
           * @attribute
           * @title Move Speed
           * @range [0, 20]
           * @step 0.5
           */
          speed = WALK + 3;

          /** @attribute @precision 2 */
          friction = SETTINGS.friction;

          /** @attribute */
          direction = new Vec3(0, 1, 0);

          /** @attribute */
          tint = new Color(1, 0.5, 0);

          /** @attribute */
          up = Vec3.UP.clone();

          /**
           * @attribute
           * @type {Entity}
           */
          target = null;

          /**
           * @attribute
           * @type {import('playcanvas').Asset}
           * @resource texture
           */
          icon;

          /** @attribute @type {number[]} */
          waves = [1, 2 * 3];

          notAnAttribute = 1;
          update(dt) {}
        }`,
    });
    expect([...attributes.keys()]).toEqual([
      'speed',
      'friction',
      'direction',
      'tint',
      'up',
      'target',
      'icon',
      'waves',
    ]);
    expect(attributes.get('speed')).toEqual({
      name: 'speed',
      type: 'number',
      array: false,
      default: 5,
      title: 'Move Speed',
      description: 'How fast the player moves.',
      min: 0,
      max: 20,
      step: 0.5,
    });
    const friction = attributes.get('friction');
    expect(friction).toMatchObject({ type: 'number', default: 0.5, step: 0.01 });
    expect(friction).not.toHaveProperty('options');
    expect(attributes.get('direction')).toMatchObject({ type: 'vec3', default: [0, 1, 0] });
    expect(attributes.get('tint')).toMatchObject({ type: 'rgba', default: [1, 0.5, 0, 1] });
    expect(attributes.get('up')).toMatchObject({ type: 'vec3', default: [0, 1, 0] });
    expect(attributes.get('target')).toMatchObject({ type: 'entity', default: null });
    expect(attributes.get('icon')).toMatchObject({ type: 'asset', assetType: 'texture' });
    expect(attributes.get('waves')).toMatchObject({ array: true, default: [1, 6] });
  });

  it('reads TypeScript types, enums and literal unions', () => {
    const attributes = attributesOf({
      'src/door.ts': `
        import * as pc from 'playcanvas';
        enum Mode { Slide, Swing = 5, Fold }
        export default class Door extends pc.Script {
          /** @attribute */
          mode = Mode.Swing;
          /** @attribute */
          side: 'left' | 'right' = 'right';
          /** @attribute */
          target?: pc.Entity | null;
          /** @attribute */
          offset!: pc.Vec2;
        }`,
    });
    expect(attributes.get('mode')).toMatchObject({ type: 'number', default: 5 });
    expect(attributes.get('mode')?.options).toEqual([
      { label: 'Slide', value: 0 },
      { label: 'Swing', value: 5 },
      { label: 'Fold', value: 6 },
    ]);
    expect(attributes.get('side')).toMatchObject({ type: 'string', default: 'right' });
    expect(attributes.get('side')?.options?.map((o) => o.value)).toEqual(['left', 'right']);
    expect(attributes.get('target')).toMatchObject({ type: 'entity', default: null });
    expect(attributes.get('offset')).toMatchObject({ type: 'vec2', default: [0, 0] });
  });

  it('names scripts the way PlayCanvas does', () => {
    const { scripts } = parse({
      'a.js': `export class SpinFast extends Script {}`,
      'b.js': `class B extends pc.ScriptType {} pc.registerScript(B, 'registered');`,
      'c.js': `class C extends pc.ScriptType { static get scriptName() { return 'getter'; } }`,
      'd.js': `
        import { Script as Base } from 'playcanvas';
        const D = class extends Base {};
        D.scriptName = 'assigned';`,
      'e.ts': `abstract class Base extends Script {}`,
      'f.js': `class Unrelated extends HTMLElement {} class Plain {}`,
    });
    expect(scripts.map((s) => [s.name, s.path])).toEqual([
      ['assigned', 'd.js'],
      ['getter', 'c.js'],
      ['registered', 'b.js'],
      ['spinFast', 'a.js'],
    ]);
  });

  it('follows imports for base classes, enums and groups', () => {
    const { scripts, problems } = parse({
      'src/base.ts': `
        import { Script } from 'playcanvas';
        export abstract class Actor extends Script {
          /** @attribute */
          health = 100;
        }`,
      'src/types/index.ts': `export * from './weapon';`,
      'src/types/weapon.ts': `
        export const WeaponKind = { Sword: 'sword', Bow: 'bow' } as const;
        /** @interface */
        export class Weapon {
          damage = 10;
          /** @type {WeaponKind} */
          kind = WeaponKind.Bow;
          /** @private */
          hidden = 1;
        }`,
      'src/scripts/zombie.ts': `
        import { Actor } from '../base.js';
        import { Weapon } from '@/types';
        export class Zombie extends Actor {
          /** @attribute */
          weapon: Weapon = new Weapon();
          /** @attribute */
          spares: Weapon[] = [];
        }`,
    });
    expect(problems).toEqual([]);
    expect(scripts.map((s) => s.name)).toEqual(['zombie']);
    const [health, weapon, spares] = scripts[0]!.attributes;
    expect(health).toMatchObject({ name: 'health', default: 100 });
    expect(weapon).toMatchObject({ type: 'json', default: { damage: 10, kind: 'bow' } });
    expect(weapon?.schema?.map((a) => a.name)).toEqual(['damage', 'kind']);
    expect(spares).toMatchObject({ type: 'json', array: true, default: [] });
  });

  it('reads conditions', () => {
    const attributes = attributesOf({
      'fog.mjs': `
        class Fog extends Script {
          /** @attribute */
          enabled = false;
          /** @attribute */
          kind = 'none';
          /**
           * @attribute
           * @visibleif {enabled && (kind !== 'none' || count > 2)}
           * @enabledif {!enabled}
           */
          count = 1;
        }`,
    });
    const visibleIf = attributes.get('count')!.visibleIf!;
    expect(isConditionMet(visibleIf, { enabled: true, kind: 'none', count: 1 })).toBe(false);
    expect(isConditionMet(visibleIf, { enabled: true, kind: 'none', count: 3 })).toBe(true);
    expect(isConditionMet(visibleIf, { enabled: true, kind: 'box', count: 1 })).toBe(true);
    expect(isConditionMet(attributes.get('count')!.enabledIf!, { enabled: true })).toBe(false);
  });

  it('reports attributes it cannot read, name clashes and syntax errors', () => {
    const { scripts, problems } = parse({
      'a.js': `
        class A extends Script {
          static scriptName = 'same';
          /** @attribute */
          x = load();
        }`,
      'b.js': `class B extends Script { static scriptName = 'same'; }`,
      'c.js': `class C extends Script {} function broken( {`,
      'other.js': `this is not javascript`,
    });
    expect(scripts.map((s) => s.name)).toEqual(['c', 'same']);
    expect(problems).toEqual([
      'a.js: the type of attribute "x" is not supported',
      'Two scripts are named "same": a.js and b.js',
      expect.stringMatching(/^c\.js:1: /),
    ]);
  });
});

describe('required attributes', () => {
  it('are marked only where a value can be left empty, also in groups', () => {
    const attributes = attributesOf({
      'src/scripts/gun.ts': `
        import { Script, Entity, Asset } from 'playcanvas';
        interface Ammo {
          /** @required */
          bullet: Asset;
        }
        class Gun extends Script {
          /** @attribute @required */
          muzzle: Entity;
          /** @attribute @required */
          ids: number[] = [];
          /** @attribute @required */
          rate = 2;
          /** @attribute */
          ammo: Ammo;
        }`,
    });
    expect(attributes.get('muzzle')?.required).toBe(true);
    expect(attributes.get('ids')?.required).toBe(true);
    expect(attributes.get('rate')).not.toHaveProperty('required');
    expect(attributes.get('ammo')?.schema?.[0]?.required).toBe(true);
  });

  it('are marked in attributes.add calls', () => {
    const attributes = attributesOf({
      'public/scripts/gun.js': `
        var Gun = pc.createScript('gun');
        Gun.attributes.add('name', { type: 'string', required: true });
        Gun.attributes.add('speed', { type: 'number', required: true });`,
    });
    expect(attributes.get('name')?.required).toBe(true);
    expect(attributes.get('speed')).not.toHaveProperty('required');
  });
});

describe('headers and spaces', () => {
  it('reads them from tags and from the options of attributes.add', () => {
    const tagged = attributesOf({
      'src/scripts/a.mjs': `
        import { Script } from 'playcanvas';
        export class A extends Script {
          /**
           * Units per second.
           * @attribute
           * @space
           * @space
           * @header Movement
           */
          speed = 1;
          /** @attribute */
          jump = 2;
        }`,
    });
    expect(tagged.get('speed')).toMatchObject({
      header: 'Movement',
      space: true,
      description: 'Units per second.',
    });
    expect(tagged.get('jump')).not.toHaveProperty('header');
    expect(tagged.get('jump')).not.toHaveProperty('space');

    const classic = attributesOf({
      'public/scripts/b.js': `
        var B = pc.createScript('b');
        B.attributes.add('speed', { type: 'number', header: 'Movement', space: true });`,
    });
    expect(classic.get('speed')).toMatchObject({ header: 'Movement', space: true });
  });
});

describe('classic scripts', () => {
  it('reads attributes.add calls', () => {
    const attributes = attributesOf({
      'public/scripts/enemy.js': `
        var Enemy = pc.createScript('enemy');
        Enemy.attributes.add('speed', { type: 'number', default: 2, min: 0, max: 9, precision: 1 });
        Enemy.attributes.add('color', { type: 'rgb', default: [1, 0, 0], title: 'Tint' });
        Enemy.attributes.add('mode', {
          type: 'string', default: 'b', enum: [{ 'Mode A': 'a' }, { 'Mode B': 'b' }]
        });
        Enemy.attributes.add('sounds', { type: 'asset', assetType: 'audio', array: true });
        Enemy.attributes.add('drops', {
          type: 'json',
          array: true,
          schema: [
            { name: 'item', type: 'string', default: 'coin' },
            { name: 'count', type: 'number' }
          ]
        });
        Enemy.prototype.update = function (dt) {};`,
    });
    expect(attributes.get('speed')).toMatchObject({ default: 2, min: 0, max: 9, step: 0.1 });
    expect(attributes.get('color')).toMatchObject({ default: [1, 0, 0], title: 'Tint' });
    expect(attributes.get('mode')?.options).toEqual([
      { label: 'Mode A', value: 'a' },
      { label: 'Mode B', value: 'b' },
    ]);
    expect(attributes.get('sounds')).toMatchObject({ array: true, assetType: 'audio' });
    expect(attributes.get('drops')?.schema).toMatchObject([
      { name: 'item', type: 'string', default: 'coin' },
      { name: 'count', type: 'number', default: 0 },
    ]);
  });
});

describe('the sources of scripts', () => {
  const exportsOf = (code: string): (string | undefined)[] => {
    const file = `import { Script } from 'playcanvas';\n${code}`;
    return parse({ 'a.ts': file }).sources.map((source) => source.class?.exportedAs);
  };

  it.each([
    ['export class A extends Script {}', 'A'],
    ['export default class A extends Script {}', 'default'],
    ["export default class extends Script { static scriptName = 'a'; }", 'default'],
    ['class A extends Script {}\nexport { A as B };', 'B'],
    ['class A extends Script {}\nexport default A;', 'default'],
    ['export const A = class extends Script {};', 'A'],
    ['const A = class extends Script {};\nexport { A };', 'A'],
  ])('knows the name that a class is exported by: %s', (code, name) => {
    expect(exportsOf(code)).toEqual([name]);
  });

  it('leaves out classes that a game cannot import', () => {
    expect(exportsOf('class A extends Script {}')).toEqual([]);
    expect(exportsOf('function make() { return class A extends Script {}; }')).toEqual([]);
    expect(exportsOf('export abstract class A extends Script {}')).toEqual([]);
  });

  it('knows which names are types, and what a class extends', () => {
    const { sources } = parse({
      'base.ts': "import { Script } from 'playcanvas';\nexport class Base extends Script {}",
      'a.ts': "import { Base } from './base';\nexport class A<T> extends Base { value?: T }",
      'c.js': "pc.createScript('c');",
    });
    expect(sources).toEqual([
      {
        name: 'base',
        path: 'base.ts',
        class: { exportedAs: 'Base', isType: true, chain: [{ path: 'base.ts', name: 'Base' }] },
      },
      {
        name: 'a',
        path: 'a.ts',
        class: {
          exportedAs: 'A',
          isType: false,
          chain: [
            { path: 'base.ts', name: 'Base' },
            { path: 'a.ts', name: 'A' },
          ],
        },
      },
      { name: 'c', path: 'c.js' },
    ]);
  });
});

describe("PlayCanvas' own scripts", () => {
  const root = resolve('node_modules/playcanvas/scripts');
  const files: Record<string, string> = {};
  for (const path of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
    if (!/\.m?js$/.test(path) || path.includes('.min.')) continue;
    files[path.replaceAll('\\', '/')] = readFileSync(join(root, path), 'utf8');
  }
  const { scripts, problems } = parse(files);

  function attribute(path: string, name: string): ScriptAttribute | undefined {
    return scripts.find((s) => s.path === path)?.attributes.find((a) => a.name === name);
  }

  it('are all understood', () => {
    // planarRenderer exists both as a classic script and as a module.
    expect(problems.filter((p) => !p.includes('planarRenderer'))).toEqual([]);
    expect(scripts.length).toBeGreaterThan(50);
  });

  it('gives accessors their documented default', () => {
    const grid = 'esm/grid.mjs';
    expect(attribute(grid, 'plane')).toMatchObject({ type: 'string', default: 'xz' });
    expect(attribute(grid, 'fadeRange')).toMatchObject({ type: 'vec2', default: [400, 1000] });
    expect(attribute(grid, 'colorX')).toMatchObject({ type: 'rgba', default: [1, 0.3, 0.3, 1] });
  });

  it('reads the groups of the camera frame script', () => {
    const ssao = attribute('esm/camera-frame.mjs', 'ssao');
    const type = ssao?.schema?.find((a) => a.name === 'type');
    expect(type?.options?.map((o) => o.value)).toEqual(['none', 'lighting', 'combine']);
    const intensity = ssao?.schema?.find((a) => a.name === 'intensity');
    expect(intensity).toMatchObject({ type: 'number', min: 0, max: 1 });
    expect(isConditionMet(intensity!.visibleIf!, { type: 'none' })).toBe(false);
  });

  it('reads the enum of the classic fly camera', () => {
    expect(attribute('camera/fly-camera.js', 'mode')?.options).toHaveLength(2);
  });
});

describe('@from', () => {
  it('is read from attributes of the type that the source has', () => {
    const attributes = attributesOf({
      'src/scripts/item.mjs': `
        import { Script, Vec3 } from 'playcanvas';
        export class Item extends Script {
          /**
           * How large it is.
           *
           * @attribute
           * @from collider.size
           */
          size = new Vec3(1, 1, 1);
          /** @attribute @from rigidbody.mass */
          mass = 5;
        }`,
    });
    expect(attributes.get('size')).toMatchObject({
      from: 'collider.size',
      description: 'How large it is.',
    });
    expect(attributes.get('mass')?.from).toBe('rigidbody.mass');
  });

  it('is reported where it cannot work, and the attribute stays', () => {
    const file = indexScriptFile(
      'a.ts',
      `
        interface Box {
          /** @from collider.size */
          size: Vec3;
        }
        class Item extends Script {
          /** @attribute @from collider.width */
          width = 1;
          /** @attribute @from collider.size */
          size = 1;
          /** @attribute */
          box: Box;
        }`,
    );
    const { scripts, problems } = collectScripts([file]);
    expect(problems).toEqual([
      'a.ts: @from of attribute "width" has to be one of collider.size, collider.middle, rigidbody.mass',
      'a.ts: @from of attribute "size" needs the type vec3 for collider.size',
      'a.ts: @from of attribute "size" does not work on the fields of a group',
    ]);
    expect(scripts[0]!.attributes.map(({ name }) => name)).toEqual(['width', 'size', 'box']);
    expect(scripts[0]!.attributes.some(({ from }) => from)).toBe(false);
  });
});
