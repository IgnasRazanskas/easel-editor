import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SavedObject } from '../../shared/merge-objects';
import { parseGlb, type Gltf } from '../../shared/models/gltf';
import { PNG, robotGlb, TestBuffer } from '../../shared/models/test-model';
import type { ProjectContents } from '../../shared/project';
import { ProjectSession } from './session';

let base: string;
/** The project's folder, and where the models are saved by another program. */
let root: string;
let exported: string;
let session: ProjectSession;
/** When files were saved, in seconds. It is long ago, and later each time. */
let time: number;

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'easel-models-'));
  root = join(base, 'game');
  exported = join(base, 'blender');
  mkdirSync(join(root, 'public'), { recursive: true });
  time = 1_600_000_000;
  open();
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

function open(): void {
  session = new ProjectSession({ path: root, name: 'Game' });
}

/** Saves a file as another program would. */
function save(file: string, contents: string | Uint8Array): string {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, contents);
  time += 10;
  utimesSync(file, time, time);
  return file;
}

const inPublic = (path: string): string => join(root, 'public', path);
const has = (path: string): boolean => existsSync(inPublic(path));
const read = (path: string): Buffer => readFileSync(inPublic(path));
const meshJson = (path: string): Gltf => parseGlb(read(path)).json;

interface Data {
  objects: SavedObject[];
  [field: string]: unknown;
}
function change<T = Data>(path: string, action: (data: T) => void): void {
  const data = JSON.parse(read(path).toString()) as T;
  action(data);
  writeFileSync(inPublic(path), JSON.stringify(data));
}
const prefab = (path = 'Robot/Robot.prefab.json'): Data =>
  JSON.parse(read(path).toString()) as Data;
const object = (name: string, path?: string): SavedObject | undefined =>
  prefab(path).objects.find((o) => o.name === name);
const component = (name: string, type: string): Record<string, unknown> =>
  object(name)!.components.find((c) => c.type === type) as unknown as Record<string, unknown>;

const records = (): string[] =>
  existsSync(join(root, '.easel/models')) ? readdirSync(join(root, '.easel/models')) : [];

async function importRobot(): Promise<string> {
  const file = save(join(exported, 'Robot.glb'), robotGlb());
  const { problem } = await session.importFiles([file], '');
  expect(problem).toBeNull();
  return file;
}

/** Looks at the project again, as when the editor gets focus. */
async function refresh(): Promise<ProjectContents | null> {
  const contents = await session.refresh();
  if (contents) session.modelsShown(contents);
  return contents;
}

/** Another version: a wider body, a hat, a lamp that is elsewhere, and other materials. */
const newRobot = (): Uint8Array =>
  robotGlb((json) => {
    json.nodes![4]!.translation = [3, 0, 0];
    json.nodes!.push({ name: 'Hat', mesh: 2 });
    json.scenes![0]!.nodes!.push(5);
    json.meshes![0]!.extras = { targetNames: ['wide'] };
    json.meshes!.push({ ...json.meshes![1]!, name: 'Hat' });
    json.materials![0]!.pbrMetallicRoughness!.roughnessFactor = 0.75;
    json.materials![1]!.pbrMetallicRoughness!.baseColorFactor = [0, 1, 0, 0.5];
  });

describe('a model that was saved again', () => {
  it('updates its files, and keeps what was changed in the project', async () => {
    const file = await importRobot();
    const before = prefab();
    change<Record<string, unknown>>('Robot/Glass.material.json', (glass) => {
      glass['opacity'] = 0.25;
    });
    change('Robot/Robot.prefab.json', ({ objects }) => {
      const lamp = objects.find(({ name }) => name === 'Lamp')!;
      lamp.components.push({ type: 'script:flicker' });
      objects.push({ id: 'mine', name: 'Hand', parent: lamp.id, components: [] });
    });
    const glass = read('Robot/Glass.material.json').toString();

    save(file, newRobot());
    const contents = await refresh();
    expect(contents?.problems).toEqual([]);
    expect(contents?.updatedModels).toEqual([
      { name: 'Robot', prefab: 'Robot/Robot.prefab.json', warnings: [] },
    ]);
    expect(meshJson('Robot/Body.mesh.glb').meshes?.[0]?.extras?.targetNames).toEqual(['wide']);
    expect(read('Robot/Metal.material.json').toString()).toContain('"gloss": 0.25');
    expect(read('Robot/Glass.material.json').toString()).toBe(glass);
    expect(has('Robot/Hat.mesh.glb')).toBe(true);

    const after = prefab();
    expect(after.objects.map(({ name }) => name).sort()).toEqual(
      [...before.objects.map(({ name }) => name), 'Hand', 'Hat'].sort(),
    );
    for (const { id, name } of before.objects) expect(object(name)?.id).toBe(id);
    expect(component('Lamp', 'transform')['position']).toEqual([3, 0, 0]);
    expect(component('Lamp', 'script:flicker')).toBeDefined();
    expect(component('Hat', 'mesh-renderer')['mesh']).toBe('Robot/Hat.mesh.glb');

    // Nothing is new anymore, also after Easel was started again.
    expect(await refresh()).toBeNull();
    open();
    expect((await session.contents()).updatedModels).toBeUndefined();
  });

  it('is found after Easel was closed, and told until the editor knows', async () => {
    const file = await importRobot();
    save(file, newRobot());
    open();
    expect((await session.contents()).updatedModels).toHaveLength(1);
    expect((await session.refresh())?.updatedModels).toHaveLength(1);
    session.modelsShown(await session.contents());
    expect(await session.refresh()).toBeNull();
  });

  it('finds files that were moved and renamed in Easel', async () => {
    const file = await importRobot();
    await session.createFolder('actors');
    await session.move([
      { from: 'Robot/Body.mesh.glb', to: 'Robot/Torso.mesh.glb' },
      { from: 'Robot/skin.png', to: 'Robot/paint.png' },
      { from: 'Robot/Robot.prefab.json', to: 'Robot/Bot.prefab.json' },
    ]);
    const { problem } = await session.move([{ from: 'Robot', to: 'actors/Bot' }]);
    expect(problem).toBeNull();

    save(file, newRobot());
    expect((await refresh())?.updatedModels?.[0]?.prefab).toBe('actors/Bot/Bot.prefab.json');
    expect(has('Robot')).toBe(false);
    const names = readdirSync(inPublic('actors/Bot'));
    expect(names).toContain('Hat.mesh.glb');
    expect(names.filter((name) => /Body|skin|Robot/.test(name))).toEqual([]);
    const torso = meshJson('actors/Bot/Torso.mesh.glb');
    expect(torso.meshes?.[0]?.extras?.targetNames).toEqual(['wide']);
    const metal = read('actors/Bot/Metal.material.json').toString();
    expect(metal).toContain('"gloss": 0.25');
    expect(metal).toContain('"actors/Bot/paint.png"');
    const text = read('actors/Bot/Bot.prefab.json').toString();
    expect(text).toContain('"actors/Bot/Torso.mesh.glb"');
    expect(text).toContain('"actors/Bot/Hat.mesh.glb"');
  });

  it('keeps images and texture settings that were changed in the project', async () => {
    const file = await importRobot();
    const other = (bytes: number[]): Uint8Array => Uint8Array.from([...PNG, ...bytes]);
    writeFileSync(inPublic('Robot/skin.png'), other([1]));
    const settings = { textures: { 'Robot/skin.png': { filter: 'nearest', srgb: false } } };
    writeFileSync(inPublic('texture-settings.json'), JSON.stringify(settings));

    const next = parseGlb(robotGlb());
    const uri = `data:image/png;base64,${Buffer.from(other([2])).toString('base64')}`;
    const { json } = next;
    json.images = json.images!.map(({ name }) => ({ name: name!, uri }));
    json.samplers = [{ wrapS: 33648 }];
    json.buffers = [
      { ...json.buffers![0]!, uri: `data:;base64,${Buffer.from(next.binary!).toString('base64')}` },
    ];
    save(file, JSON.stringify(json));
    const contents = await refresh();
    expect(contents?.updatedModels?.[0]?.warnings).toEqual([
      'Robot.glb: The image skin.png was changed in the project, so it was not replaced.',
    ]);
    expect(read('Robot/skin.png')).toEqual(Buffer.from(other([1])));
    expect(read('Robot/bumps.png')).toEqual(Buffer.from(other([2])));
    expect(contents?.textureSettings).toMatchObject(settings.textures);
  });

  it('does not bring back what was deleted, unless the prefab needs it', async () => {
    const file = await importRobot();
    for (const name of ['Walk.anim.glb', 'Body.mesh.glb']) rmSync(inPublic(`Robot/${name}`));
    change('Robot/Robot.prefab.json', (data) => {
      data.objects = data.objects.filter(({ name }) => name !== 'Lamp');
    });
    rmSync(inPublic('Robot/Lamp.mesh.glb'));
    save(file, newRobot());
    await refresh();
    expect(has('Robot/Walk.anim.glb')).toBe(false);
    expect(has('Robot/Body.mesh.glb')).toBe(true);
    expect(has('Robot/Lamp.mesh.glb')).toBe(false);
    expect(object('Lamp')).toBeUndefined();
  });

  it('is left alone once all of its files are deleted', async () => {
    const file = await importRobot();
    const trash = (path: string): Promise<void> => rm(path, { recursive: true });
    expect(records()).toHaveLength(1);
    await session.delete(['Robot'], trash);
    expect(records()).toEqual([]);
    save(file, newRobot());
    expect(await refresh()).toBeNull();
    expect(has('Robot')).toBe(false);
  });

  it('waits for one that is still being saved, and tells about one that is damaged', async () => {
    const file = await importRobot();
    const mesh = read('Robot/Body.mesh.glb');
    writeFileSync(file, newRobot().slice(0, 900));
    expect(await refresh()).toBeNull();
    expect(session.isModelUnfinished).toBe(true);

    save(file, newRobot().slice(0, 900));
    const problem = 'Robot.glb was saved again, but Robot could not be updated. It is damaged.';
    expect((await refresh())?.problems).toEqual([expect.stringContaining(problem.slice(0, -1))]);
    expect(session.isModelUnfinished).toBe(false);
    expect(read('Robot/Body.mesh.glb')).toEqual(mesh);

    save(file, newRobot());
    const contents = await refresh();
    expect(contents?.problems).toEqual([]);
    expect(contents?.updatedModels).toHaveLength(1);
  });

  it('changes nothing while its prefab is damaged', async () => {
    const file = await importRobot();
    const mesh = read('Robot/Body.mesh.glb');
    const text = read('Robot/Robot.prefab.json');
    writeFileSync(inPublic('Robot/Robot.prefab.json'), '<<<<<<< HEAD');
    save(file, newRobot());
    const contents = await refresh();
    expect(contents?.problems.join()).toContain('Robot.prefab.json is damaged.');
    expect(read('Robot/Body.mesh.glb')).toEqual(mesh);
    writeFileSync(inPublic('Robot/Robot.prefab.json'), text);
    expect((await refresh())?.updatedModels).toHaveLength(1);
    expect(object('Hat')).toBeDefined();
  });

  it('is also updated when only a file that it refers to changed', async () => {
    const data = new TestBuffer();
    const position = data.floats('VEC3', [0, 0, 0, 1, 0, 0, 0, 1, 0]);
    const { accessors, bufferViews } = data;
    const gltf = {
      asset: { version: '2.0' },
      ...{ accessors, bufferViews, buffers: [{ uri: 'tri.bin', byteLength: 36 }] },
      nodes: [{ name: 'Tri', mesh: 0 }],
      meshes: [{ name: 'Tri', primitives: [{ attributes: { POSITION: position } }] }],
    };
    save(join(exported, 'tri.bin'), new Uint8Array(36));
    const file = save(join(exported, 'Tri.gltf'), JSON.stringify(gltf));
    await session.importFiles([file], '');
    const mesh = read('Tri/Tri.mesh.glb');
    save(join(exported, 'tri.bin'), new Uint8Array(36).fill(1));
    expect((await refresh())?.updatedModels).toEqual([{ name: 'Tri', prefab: null, warnings: [] }]);
    expect(read('Tri/Tri.mesh.glb')).not.toEqual(mesh);
  });
});

describe('a model in the project', () => {
  it('is updated on every computer, also after it was moved', async () => {
    save(inPublic('source/Robot.glb'), robotGlb());
    await session.refresh();
    await session.splitModel('source/Robot.glb');
    await session.move([{ from: 'source/Robot.glb', to: 'source/Bot.glb' }]);
    // What only this computer knows is not in version control.
    expect(readFileSync(join(root, '.easel/model-files/.gitignore'), 'utf8')).toBe('*\n');
    rmSync(join(root, '.easel/model-files'), { recursive: true });
    save(inPublic('source/Bot.glb'), newRobot());
    open();
    const contents = await session.contents();
    expect(contents.problems).toEqual([]);
    expect(contents.updatedModels).toHaveLength(1);
    expect(object('Hat', 'source/Robot/Robot.prefab.json')).toBeDefined();
  });

  it('is not read from outside of the project by a record from someone else', async () => {
    await importRobot();
    const [name] = records();
    const file = join(root, '.easel/models', name!);
    const text = readFileSync(file, 'utf8');
    save(join(base, 'Secret.glb'), newRobot());
    writeFileSync(file, text.replace('"hash"', '"source": "../Secret.glb",\n  "hash"'));
    const problem = `.easel/models/${name} is damaged, so the files of its model are not updated anymore.`;
    expect((await refresh())?.problems).toEqual([problem]);
    writeFileSync(file, text.replaceAll('"Robot/Body.mesh.glb"', '"../../Body.mesh.glb"'));
    expect((await session.refresh()) ?? (await session.contents())).toMatchObject({
      problems: [problem],
    });
  });
});
