import { describe, expect, it } from 'vitest';
import { parseMaterial } from '../materials';
import { accessorBytes, parseGlb, readModel, type Gltf, type Model } from './gltf';
import { splitModel, type PreviousSplit, type SplitModel } from './split-model';
import { PNG, robotGlb, TestBuffer } from './test-model';

const noFiles = (path: string): Promise<Uint8Array> => Promise.reject(new Error(`no ${path}`));

let ids = 0;
const createId = (): string => `id-${++ids}`;

async function split(glb: Uint8Array, name = 'Robot'): Promise<SplitModel> {
  const model = await readModel(glb, noFiles);
  return splitModel(model, { name, folder: `models/${name}`, createId });
}

interface PrefabObject {
  id: string;
  name: string;
  parent: string | null;
  components: Record<string, unknown>[];
}

function contentsOf(result: SplitModel, path: string): string | Uint8Array {
  const file = result.files.find((f) => f.path === path);
  if (!file) throw new Error(`There is no ${path} in ${result.files.map((f) => f.path).join()}`);
  return file.contents;
}

function objectsOf(result: SplitModel): PrefabObject[] {
  const text = contentsOf(result, result.prefab ?? '') as string;
  return (JSON.parse(text) as { objects: PrefabObject[] }).objects;
}

const glbOf = (result: SplitModel, path: string): Model => {
  const { json, binary } = parseGlb(contentsOf(result, path) as Uint8Array);
  return { json, buffers: [binary ?? new Uint8Array()], images: new Map() };
};

const floats = (bytes: Uint8Array): number[] => [...new Float32Array(bytes.slice().buffer)];

describe('splitting a model', () => {
  it('makes a file of each mesh, material, image and clip, and a prefab', async () => {
    const result = await split(robotGlb());
    expect(result.files.map((file) => file.path).sort()).toEqual([
      'models/Robot/Body.mesh.glb',
      'models/Robot/Glass.material.json',
      'models/Robot/Idle.anim.glb',
      'models/Robot/Lamp.mesh.glb',
      'models/Robot/Metal.material.json',
      'models/Robot/Robot.prefab.json',
      'models/Robot/Walk.anim.glb',
      'models/Robot/bumps.png',
      'models/Robot/skin.png',
    ]);
    expect(result.warnings).toEqual([]);
    expect(contentsOf(result, 'models/Robot/skin.png')).toEqual(PNG);
  });

  it('keeps the hierarchy in the prefab, with the parts where they belong', async () => {
    const objects = objectsOf(await split(robotGlb()));
    const [root, armature, hip, leg, body, lamp] = objects;
    expect(objects.map((o) => o.name)).toEqual(
      // Bones before the rest of the hierarchy would be wrong: parents come before their children.
      ['Robot', 'Armature', 'Hip', 'Leg', 'Body', 'Lamp'],
    );
    expect(root).toMatchObject({
      parent: null,
      components: [
        { type: 'transform', position: [0, 0, 0] },
        { type: 'anim', clip: 'models/Robot/Idle.anim.glb' },
      ],
    });
    expect(armature).toMatchObject({ parent: root?.id, components: [{ scale: [0.5, 0.5, 0.5] }] });
    expect(hip).toMatchObject({ parent: armature?.id, components: [{ position: [0, 1, 0] }] });
    expect(leg).toMatchObject({ parent: hip?.id, components: [{ rotation: [0, 0, 90] }] });
    expect(body?.components[1]).toEqual({
      type: 'mesh-renderer',
      mesh: 'models/Robot/Body.mesh.glb',
      materials: ['models/Robot/Metal.material.json', 'models/Robot/Glass.material.json'],
      rootBone: hip?.id,
    });
    expect(lamp?.components[1]).toEqual({
      type: 'mesh-renderer',
      mesh: 'models/Robot/Lamp.mesh.glb',
    });
  });

  it('writes meshes with their slots, bones and data', async () => {
    const result = await split(robotGlb());
    const mesh = glbOf(result, 'models/Robot/Body.mesh.glb');
    const { meshes = [], materials = [], nodes = [], skins = [], accessors = [] } = mesh.json;
    expect(meshes.map((m) => m.primitives.map((p) => p.material))).toEqual([[0, 1]]);
    expect(materials.map((m) => m.name)).toEqual(['Metal', 'Glass']);
    expect(skins[0]?.joints.map((i) => nodes[i]?.name)).toEqual(['Hip', 'Leg']);
    const position = meshes[0]?.primitives[0]?.attributes['POSITION'] ?? -1;
    expect(accessors[position]).toMatchObject({ min: [0, 0, 0], max: [1, 2, 0] });
    expect(floats(accessorBytes(mesh, position))).toEqual([0, 0, 0, 1, 0, 0, 0, 2, 0]);
    // Data that both parts use is there once.
    expect(accessors.length).toBe(7);
  });

  it('writes clips with the path to what they move', async () => {
    const clip = glbOf(await split(robotGlb()), 'models/Robot/Idle.anim.glb');
    const { nodes = [], animations = [], scenes } = clip.json;
    expect(nodes.map((node) => [node.name, node.children])).toEqual([
      ['Leg', undefined],
      ['Hip', [0]],
      ['Armature', [1]],
    ]);
    expect(scenes?.[0]?.nodes).toEqual([2]);
    expect(animations[0]?.name).toBe('Idle');
    expect(animations[0]?.channels[0]?.target).toEqual({ node: 0, path: 'translation' });
  });

  it('converts materials and the settings of their images', async () => {
    const result = await split(robotGlb());
    const read = (name: string) =>
      parseMaterial(contentsOf(result, `models/Robot/${name}.material.json`) as string);
    expect(read('Metal')).toMatchObject({
      colorMap: 'models/Robot/skin.png',
      normalMap: 'models/Robot/bumps.png',
      normalStrength: 0.5,
      metalness: 1,
      gloss: 0.75,
      opacityMap: null,
      blend: 'opaque',
    });
    expect(read('Glass')).toMatchObject({ color: [1, 0, 0], opacity: 0.5, blend: 'alpha' });
    expect(result.textures).toEqual({
      'models/Robot/skin.png': { filter: 'nearest', wrapU: 'clamp', mipmaps: false },
    });
  });

  it('reads metalness and roughness from the channels of their image', async () => {
    const result = await split(
      robotGlb((json) => {
        json.materials = [
          {
            pbrMetallicRoughness: { metallicRoughnessTexture: { index: 1, texCoord: 1 } },
            alphaMode: 'MASK',
            extensions: { KHR_materials_clearcoat: {} },
          },
        ];
      }),
    );
    const text = contentsOf(result, 'models/Robot/Material 0.material.json') as string;
    expect(parseMaterial(text)).toMatchObject({
      metalness: 1,
      metalnessMap: 'models/Robot/bumps.png',
      metalnessChannel: 'b',
      gloss: 1,
      glossMap: 'models/Robot/bumps.png',
      glossChannel: 'g',
      glossInvert: true,
      alphaTest: 0.5,
      secondUv: ['metalnessMap', 'glossMap'],
    });
    expect(result.warnings).toEqual([
      'The material Material 0 has clear coat, which is not supported.',
    ]);
  });

  it('makes one object of a model that is one, unless it is moved', async () => {
    const data = new TestBuffer();
    const POSITION = data.floats('VEC3', [0, 0, 0, 1, 0, 0, 0, 1, 0]);
    const json: Gltf = {
      nodes: [{ name: 'Cube.001', mesh: 0 }],
      meshes: [{ name: 'a/b', primitives: [{ attributes: { POSITION } }] }],
    };
    const single = objectsOf(await split(data.glb(json), 'Crate'));
    expect(single.map((o) => o.name)).toEqual(['Crate']);
    expect(single[0]?.components[1]).toMatchObject({ mesh: 'models/Crate/a_b.mesh.glb' });

    json.nodes = [{ name: 'Cube.001', mesh: 0, translation: [0, 1, 0] }];
    const moved = objectsOf(await split(data.glb(json), 'Crate'));
    expect(moved.map((o) => o.name)).toEqual(['Crate', 'Cube.001']);
  });

  it('gives objects and files that have the same name different ones', async () => {
    const result = await split(
      robotGlb((json) => {
        for (const node of json.nodes ?? []) node.name = 'Same';
        for (const mesh of json.meshes ?? []) mesh.name = 'Same';
      }),
    );
    const objects = objectsOf(result);
    const paths = objects.map((o) => `${o.parent}/${o.name}`);
    expect(new Set(paths).size).toBe(paths.length);
    expect(result.files.filter((f) => /Same.*\.mesh\.glb$/.test(f.path)).length).toBe(2);
    // Meshes find their bones by name, so nothing else can have it.
    const { nodes = [] } = glbOf(result, 'models/Robot/Same.mesh.glb').json;
    for (const bone of nodes.slice(1)) {
      expect(objects.filter((o) => o.name === bone.name).length).toBe(1);
    }
  });

  describe('that was split before', () => {
    const crate = async (nodes: Gltf['nodes'], previous?: PreviousSplit): Promise<SplitModel> => {
      const data = new TestBuffer();
      const POSITION = data.floats('VEC3', [0, 0, 0, 1, 0, 0, 0, 1, 0]);
      const model = await readModel(
        data.glb({ nodes, meshes: [{ name: 'Box', primitives: [{ attributes: { POSITION } }] }] }),
        noFiles,
      );
      return splitModel(model, { name: 'Crate', folder: '', createId, previous });
    };
    const box = { name: 'Box', mesh: 0 };
    const treeOf = (result: SplitModel): string[] => {
      const objects = objectsOf(result);
      return objects.map((o) => [objects.find((p) => p.id === o.parent)?.name, o.name].join('/'));
    };

    it('keeps the object at the top of the prefab', async () => {
      const { rootNode } = await crate([box]);
      expect(rootNode).toBe('Box');
      const slots = new Map<string, string[]>();
      const lid = { name: 'Lid', mesh: 0, translation: [0, 1, 0] };
      expect(treeOf(await crate([lid, box], { rootNode, slots }))).toEqual(['/Crate', 'Crate/Lid']);
      expect(treeOf(await crate([lid, box]))).toEqual(['/Crate', 'Crate/Lid', 'Crate/Box']);
      expect(treeOf(await crate([box], { rootNode: null, slots }))).toEqual([
        '/Crate',
        'Crate/Box',
      ]);
      // The lid would be scaled with it.
      const large = { ...box, scale: [2, 2, 2] };
      expect(treeOf(await crate([large, lid], { rootNode, slots }))).toEqual([
        '/Crate',
        'Crate/Box',
        'Crate/Lid',
      ]);
    });

    it('keeps the slots of a mesh in their order, with new ones last', async () => {
      const model = await readModel(
        robotGlb((json) => {
          const [body] = json.meshes ?? [];
          const [metal, glass] = body?.primitives ?? [];
          json.materials?.push({ name: 'Rubber' });
          if (body && metal && glass) body.primitives = [{ ...metal, material: 2 }, glass, metal];
        }),
        noFiles,
      );
      const slots = new Map([['Body.mesh.glb', ['Metal', 'Glass']]]);
      const options = { name: 'Robot', folder: 'r', createId };
      const result = splitModel(model, { ...options, previous: { rootNode: null, slots } });
      const names = ['Metal', 'Glass', 'Rubber'];
      expect(result.files.find((f) => f.key === 'Body.mesh.glb')?.slots).toEqual(names);
      expect(glbOf(result, 'r/Body.mesh.glb').json.materials?.map((m) => m.name)).toEqual(names);
      const body = objectsOf(result).find((o) => o.name === 'Body');
      expect(body?.components[1]?.['materials']).toEqual(
        names.map((name) => `r/${name}.material.json`),
      );
    });
  });

  it('refuses what it cannot read, and says why', async () => {
    const problemOf = (glb: Uint8Array): Promise<string | null> =>
      split(glb).then(
        () => null,
        (error: unknown) => (error as Error).message,
      );
    const requiring = (extension: string): Uint8Array =>
      robotGlb((json) => (json.extensionsRequired = [extension]));
    expect(await problemOf(requiring('KHR_draco_mesh_compression'))).toMatch(/Draco/);
    expect(await problemOf(requiring('KHR_texture_basisu'))).toMatch(/Basis/);
    expect(await problemOf(requiring('KHR_materials_unlit'))).toBeNull();
    expect(await problemOf(new Uint8Array(40))).toMatch(/damaged/);
    expect(await problemOf(robotGlb().slice(0, -40))).toMatch(/damaged/);
    const empty = robotGlb((json) => {
      json.meshes = [];
      json.animations = [];
      json.nodes = [];
      json.scenes = [];
    });
    expect(await problemOf(empty)).toMatch(/nothing in it/);
  });
});

describe('reading a model', () => {
  it('takes the files next to a .gltf', async () => {
    const bytes = new Uint8Array(Float32Array.from([1, 2, 3]).buffer);
    const json: Gltf = {
      asset: { version: '2.0' },
      buffers: [{ uri: 'my%20data.bin', byteLength: 12 }],
      bufferViews: [{ buffer: 0, byteLength: 12 }],
      accessors: [{ bufferView: 0, componentType: 5126, count: 1, type: 'VEC3' }],
      images: [{ uri: `data:image/png;base64,${btoa(String.fromCharCode(...PNG))}` }],
    };
    const asked: string[] = [];
    const model = await readModel(new TextEncoder().encode(JSON.stringify(json)), (path) => {
      asked.push(path);
      return Promise.resolve(bytes);
    });
    expect(asked).toEqual(['my data.bin']);
    expect(floats(accessorBytes(model, 0))).toEqual([1, 2, 3]);
    expect(model.images.get(0)).toEqual(PNG);
  });

  it('untangles data that is mixed or only says what differs', async () => {
    const data = new TestBuffer();
    data.floats('VEC3', [1, 2, 3, 9, 9, 9, 4, 5, 6, 9, 9, 9]);
    const places = data.shorts('SCALAR', [1]);
    const values = data.floats('VEC3', [7, 8, 9]);
    const view = data.bufferViews[0];
    if (view) view.byteStride = 24;
    data.accessors[0] = { bufferView: 0, componentType: 5126, count: 2, type: 'VEC3' };
    const sparse = {
      count: 1,
      indices: { bufferView: places, componentType: 5123 },
      values: { bufferView: values },
    };
    data.accessors.push({ componentType: 5126, count: 2, type: 'VEC3', sparse });
    const model = await readModel(data.glb({}), noFiles);
    expect(floats(accessorBytes(model, 0))).toEqual([1, 2, 3, 4, 5, 6]);
    expect(floats(accessorBytes(model, 3))).toEqual([0, 0, 0, 7, 8, 9]);
  });
});
