import { writeGlb, type Gltf, type GltfAccessor, type GltfBufferView } from './gltf';

/** Collects data for a model that a test makes. */
export class TestBuffer {
  readonly accessors: GltfAccessor[] = [];
  readonly bufferViews: GltfBufferView[] = [];
  readonly chunks: Uint8Array[] = [];
  private length = 0;

  floats(type: string, values: readonly number[], range?: Partial<GltfAccessor>): number {
    const components = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type] ?? 1;
    const accessor = { componentType: 5126, count: values.length / components, type, ...range };
    return this.add(new Uint8Array(Float32Array.from(values).buffer), accessor);
  }

  shorts(type: string, values: readonly number[]): number {
    const components = type === 'VEC4' ? 4 : 1;
    const accessor = { componentType: 5123, count: values.length / components, type };
    return this.add(new Uint8Array(Uint16Array.from(values).buffer), accessor);
  }

  view(bytes: Uint8Array): number {
    const view = { buffer: 0, byteOffset: this.length, byteLength: bytes.length };
    const padded = new Uint8Array(Math.ceil(bytes.length / 4) * 4);
    padded.set(bytes);
    this.chunks.push(padded);
    this.length += padded.length;
    return this.bufferViews.push(view) - 1;
  }

  private add(bytes: Uint8Array, accessor: Omit<GltfAccessor, 'bufferView'>): number {
    return this.accessors.push({ bufferView: this.view(bytes), ...accessor }) - 1;
  }

  glb(json: Gltf): Uint8Array {
    const { accessors, bufferViews } = this;
    return writeGlb({ ...json, accessors, bufferViews }, this.chunks);
  }
}

/** The first bytes of a PNG file, which are enough to tell that it is one. */
export const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** A clip that moves one object, with keys at these times in seconds. */
export function clipGlb(times: readonly number[]): Uint8Array {
  const data = new TestBuffer();
  const input = data.floats('SCALAR', times);
  const output = data.floats(
    'VEC3',
    times.flatMap((time) => [0, time, 0]),
  );
  const channels = [{ sampler: 0, target: { node: 0, path: 'translation' } }];
  return data.glb({
    asset: { version: '2.0' },
    nodes: [{ name: 'Hip' }],
    animations: [{ name: 'Clip', channels, samplers: [{ input, output }] }],
  });
}

/**
 * A robot: `Armature` with the bones `Hip` and `Leg` and a skinned `Body` in two materials, and
 * next to it a `Lamp` that uses a mesh without material. It has the clips Idle and Walk.
 */
export function robotGlb(change: (json: Gltf) => void = () => undefined): Uint8Array {
  const data = new TestBuffer();
  const position = data.floats('VEC3', [0, 0, 0, 1, 0, 0, 0, 2, 0]);
  const normal = data.floats('VEC3', [0, 0, 1, 0, 0, 1, 0, 0, 1]);
  const uv = data.floats('VEC2', [0, 0, 1, 0, 0, 1]);
  const joints = data.shorts('VEC4', [0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
  const weights = data.floats('VEC4', [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
  const indices = data.shorts('SCALAR', [0, 1, 2]);
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const inverseBindMatrices = data.floats('MAT4', [...identity, ...identity]);
  const times = data.floats('SCALAR', [0, 0.5], { min: [0], max: [0.5] });
  const moves = data.floats('VEC3', [0, 0, 0, 0, 1, 0]);
  const image = data.view(PNG);

  const skinned = { POSITION: position, NORMAL: normal, TEXCOORD_0: uv };
  const attributes = { ...skinned, JOINTS_0: joints, WEIGHTS_0: weights };
  const clip = (name: string, node: number) => ({
    name,
    channels: [{ sampler: 0, target: { node, path: 'translation' } }],
    samplers: [{ input: times, output: moves }],
  });
  const json: Gltf = {
    scene: 0,
    scenes: [{ nodes: [0, 4] }],
    nodes: [
      { name: 'Armature', children: [1, 3], scale: [0.5, 0.5, 0.5] },
      { name: 'Hip', children: [2], translation: [0, 1, 0] },
      { name: 'Leg', rotation: [0, 0, Math.SQRT1_2, Math.SQRT1_2] },
      { name: 'Body', mesh: 0, skin: 0 },
      { name: 'Lamp', mesh: 1 },
    ],
    meshes: [
      {
        name: 'Body',
        primitives: [
          { attributes, indices, material: 0 },
          { attributes, indices, material: 1 },
        ],
      },
      { name: 'Lamp', primitives: [{ attributes: { POSITION: position } }] },
    ],
    skins: [{ joints: [1, 2], inverseBindMatrices }],
    materials: [
      {
        name: 'Metal',
        pbrMetallicRoughness: { baseColorTexture: { index: 0 }, roughnessFactor: 0.25 },
        normalTexture: { index: 1, scale: 0.5 },
      },
      { name: 'Glass', pbrMetallicRoughness: { baseColorFactor: [1, 0, 0, 0.5] } },
    ],
    textures: [{ source: 0, sampler: 0 }, { source: 1 }],
    samplers: [{ magFilter: 9728, minFilter: 9728, wrapS: 33071 }],
    images: [
      { name: 'skin', bufferView: image, mimeType: 'image/png' },
      { name: 'bumps.png', bufferView: image, mimeType: 'image/png' },
    ],
    animations: [clip('Armature|Walk', 1), clip('Armature|Idle', 2)],
  };
  const [, glass] = json.materials ?? [];
  if (glass) glass.alphaMode = 'BLEND';
  change(json);
  return data.glb(json);
}
