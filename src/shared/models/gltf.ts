import { isRecord } from '../records';

/*
 * Reading and writing glTF files (https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html), as
 * far as splitting a model needs it.
 */

export interface GltfNode {
  name?: string;
  children?: number[];
  mesh?: number;
  skin?: number;
  matrix?: number[];
  translation?: number[];
  rotation?: number[];
  scale?: number[];
}

export interface GltfPrimitive {
  attributes: Record<string, number>;
  indices?: number;
  material?: number;
  mode?: number;
  targets?: Record<string, number>[];
}

export interface GltfMesh {
  name?: string;
  primitives: GltfPrimitive[];
  weights?: number[];
  extras?: { targetNames?: string[] };
}

export interface GltfAccessor {
  bufferView?: number;
  byteOffset?: number;
  componentType: number;
  normalized?: boolean;
  count: number;
  type: string;
  min?: number[];
  max?: number[];
  sparse?: {
    count: number;
    indices: { bufferView: number; byteOffset?: number; componentType: number };
    values: { bufferView: number; byteOffset?: number };
  };
}

export interface GltfBufferView {
  buffer: number;
  byteOffset?: number;
  byteLength: number;
  byteStride?: number;
  target?: number;
}

export interface GltfTextureInfo {
  index: number;
  texCoord?: number;
  scale?: number;
  extensions?: {
    KHR_texture_transform?: { offset?: number[]; scale?: number[]; rotation?: number };
  };
}

export interface GltfMaterial {
  name?: string;
  pbrMetallicRoughness?: {
    baseColorFactor?: number[];
    baseColorTexture?: GltfTextureInfo;
    metallicFactor?: number;
    roughnessFactor?: number;
    metallicRoughnessTexture?: GltfTextureInfo;
  };
  normalTexture?: GltfTextureInfo;
  occlusionTexture?: GltfTextureInfo;
  emissiveFactor?: number[];
  emissiveTexture?: GltfTextureInfo;
  alphaMode?: string;
  alphaCutoff?: number;
  doubleSided?: boolean;
  extensions?: Record<string, unknown>;
}

export interface GltfTexture {
  source?: number;
  sampler?: number;
  extensions?: Record<string, { source?: number } | undefined>;
}

export interface GltfSampler {
  magFilter?: number;
  minFilter?: number;
  wrapS?: number;
  wrapT?: number;
}

export interface GltfImage {
  name?: string;
  uri?: string;
  mimeType?: string;
  bufferView?: number;
}

export interface GltfSkin {
  joints: number[];
  inverseBindMatrices?: number;
}

export interface GltfAnimation {
  name?: string;
  channels: { sampler: number; target: { node?: number; path: string } }[];
  samplers: { input: number; output: number; interpolation?: string }[];
}

export interface Gltf {
  asset?: { version?: string };
  scene?: number;
  scenes?: { name?: string; nodes?: number[] }[];
  nodes?: GltfNode[];
  meshes?: GltfMesh[];
  accessors?: GltfAccessor[];
  bufferViews?: GltfBufferView[];
  buffers?: { uri?: string; byteLength: number }[];
  materials?: GltfMaterial[];
  textures?: GltfTexture[];
  samplers?: GltfSampler[];
  images?: GltfImage[];
  skins?: GltfSkin[];
  animations?: GltfAnimation[];
  extensionsRequired?: string[];
  extensionsUsed?: string[];
}

/** A model with everything it needs, also what is in other files. */
export interface Model {
  json: Gltf;
  /** The contents of `json.buffers`, in the same order. */
  buffers: Uint8Array[];
  /** The contents of the images that are not in a buffer, by their index. */
  images: Map<number, Uint8Array>;
}

/** A model cannot be read. The message is meant for the user. */
export class ModelError extends Error {
  override name = 'ModelError';
}

const GLB_MAGIC = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const BINARY_CHUNK = 0x004e4942;

const COMPONENT_BYTES = new Map([
  [5120, 1],
  [5121, 1],
  [5122, 2],
  [5123, 2],
  [5125, 4],
  [5126, 4],
]);
const COMPONENT_COUNTS = new Map([
  ['SCALAR', 1],
  ['VEC2', 2],
  ['VEC3', 3],
  ['VEC4', 4],
  ['MAT2', 4],
  ['MAT3', 9],
  ['MAT4', 16],
]);
const FLOAT = 5126;

const viewOf = (bytes: Uint8Array): DataView =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/**
 * Reads the parts of a GLB file. `binary` is null if it has none.
 * @param bytes The file, or only its beginning if the binary part is not needed.
 */
export function parseGlb(bytes: Uint8Array): { json: Gltf; binary: Uint8Array | null } {
  const view = viewOf(bytes);
  if (bytes.length < 20 || view.getUint32(0, true) !== GLB_MAGIC) {
    throw new ModelError('It is not a GLB file.');
  }
  if (view.getUint32(4, true) !== 2) throw new ModelError('Only glTF 2.0 can be read.');
  const jsonLength = view.getUint32(12, true);
  if (view.getUint32(16, true) !== JSON_CHUNK || 20 + jsonLength > bytes.length) {
    throw new ModelError('It is damaged.');
  }
  const json = parseJson(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength)));
  const next = 20 + jsonLength;
  if (next + 8 > bytes.length || view.getUint32(next + 4, true) !== BINARY_CHUNK) {
    return { json, binary: null };
  }
  return { json, binary: bytes.subarray(next + 8, next + 8 + view.getUint32(next, true)) };
}

function parseJson(text: string): Gltf {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ModelError('It is damaged.');
  }
  if (!isRecord(json) || !isRecord(json['asset'])) throw new ModelError('It is not a glTF file.');
  if (!String(json['asset']['version']).startsWith('2.')) {
    throw new ModelError('Only glTF 2.0 can be read.');
  }
  return json;
}

/**
 * Reads a `.glb` or `.gltf` file.
 * @param read Reads a file that it refers to, given relative to the folder of the model.
 */
export async function readModel(
  bytes: Uint8Array,
  read: (path: string) => Promise<Uint8Array>,
): Promise<Model> {
  const isGlb = bytes.length >= 4 && viewOf(bytes).getUint32(0, true) === GLB_MAGIC;
  const { json, binary } = isGlb
    ? parseGlb(bytes)
    : { json: parseJson(new TextDecoder().decode(bytes)), binary: null };

  const readUri = async (uri: string): Promise<Uint8Array> => {
    const data = /^data:[^,]*?(;base64)?,(.*)$/is.exec(uri);
    if (data) return decodeData(data[2] ?? '', data[1] !== undefined);
    if (/^[a-z][a-z\d+.-]+:/i.test(uri)) throw new ModelError(`${uri}, which it uses, is no file.`);
    return read(decodePath(uri));
  };

  const buffers: Uint8Array[] = [];
  for (const { uri } of json.buffers ?? []) {
    if (uri !== undefined) buffers.push(await readUri(uri));
    else buffers.push(binary ?? new Uint8Array());
  }
  const images: Model['images'] = new Map();
  for (const [i, { uri }] of (json.images ?? []).entries()) {
    if (uri !== undefined) images.set(i, await readUri(uri));
  }
  return { json, buffers, images };
}

/** Some programs write paths as they are, such as `50% grey.png`, which is not a valid URI. */
function decodePath(uri: string): string {
  try {
    return decodeURIComponent(uri);
  } catch {
    return uri;
  }
}

function decodeData(text: string, isBase64: boolean): Uint8Array {
  if (!isBase64) return new TextEncoder().encode(decodeURIComponent(text));
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
}

/** The bytes of a buffer view, without copying them. */
export function bufferViewBytes({ json, buffers }: Model, index: number): Uint8Array {
  const view = json.bufferViews?.[index];
  const buffer = view && buffers[view.buffer];
  const start = view?.byteOffset ?? 0;
  if (!view || !buffer || start + view.byteLength > buffer.length) {
    throw new ModelError('It is damaged: some of its data is missing.');
  }
  return buffer.subarray(start, start + view.byteLength);
}

interface AccessorLayout {
  componentBytes: number;
  components: number;
  elementBytes: number;
}

function layoutOf({ componentType, type }: GltfAccessor): AccessorLayout {
  const componentBytes = COMPONENT_BYTES.get(componentType);
  const components = COMPONENT_COUNTS.get(type);
  if (componentBytes === undefined || components === undefined) {
    throw new ModelError('It is damaged: it has data of an unknown type.');
  }
  return { componentBytes, components, elementBytes: componentBytes * components };
}

/** The values of an accessor, one right after the other, with the sparse ones filled in. */
export function accessorBytes(model: Model, index: number): Uint8Array {
  const accessor = model.json.accessors?.[index];
  if (!accessor) throw new ModelError('It is damaged: some of its data is missing.');
  const { elementBytes } = layoutOf(accessor);
  const { count, bufferView, sparse } = accessor;

  const copyElements = (
    view: number,
    offset: number,
    target: Uint8Array,
    elements: number,
    place: (i: number) => number,
  ): void => {
    const source = bufferViewBytes(model, view);
    const stride = model.json.bufferViews?.[view]?.byteStride ?? elementBytes;
    if (elements > 0 && offset + (elements - 1) * stride + elementBytes > source.length) {
      throw new ModelError('It is damaged: some of its data is missing.');
    }
    for (let i = 0; i < elements; i++) {
      const start = offset + i * stride;
      target.set(source.subarray(start, start + elementBytes), place(i) * elementBytes);
    }
  };

  if (bufferView !== undefined && !sparse) {
    const stride = model.json.bufferViews?.[bufferView]?.byteStride ?? elementBytes;
    const start = accessor.byteOffset ?? 0;
    const source = bufferViewBytes(model, bufferView);
    if (stride === elementBytes && start + count * elementBytes <= source.length) {
      return source.subarray(start, start + count * elementBytes);
    }
  }
  const result = new Uint8Array(count * elementBytes);
  if (bufferView !== undefined) {
    copyElements(bufferView, accessor.byteOffset ?? 0, result, count, (i) => i);
  }
  if (sparse) {
    const places = readIndices(model, sparse);
    const { values } = sparse;
    copyElements(values.bufferView, values.byteOffset ?? 0, result, sparse.count, (i) => {
      const place = places[i] ?? 0;
      if (place >= count) throw new ModelError('It is damaged: it has data for a missing vertex.');
      return place;
    });
  }
  return result;
}

function readIndices(model: Model, sparse: NonNullable<GltfAccessor['sparse']>): number[] {
  const { bufferView, byteOffset = 0, componentType } = sparse.indices;
  const bytes = COMPONENT_BYTES.get(componentType) ?? 4;
  const view = viewOf(bufferViewBytes(model, bufferView));
  return Array.from({ length: sparse.count }, (_, i) => {
    const offset = byteOffset + i * bytes;
    if (bytes === 1) return view.getUint8(offset);
    return bytes === 2 ? view.getUint16(offset, true) : view.getUint32(offset, true);
  });
}

const ARRAY_BUFFER = 34962;
const ELEMENT_ARRAY_BUFFER = 34963;

/** Makes a GLB file out of some of the data of another model. */
export class GlbWriter {
  private readonly accessors: GltfAccessor[] = [];
  private readonly bufferViews: GltfBufferView[] = [];
  private readonly chunks: Uint8Array[] = [];
  private length = 0;
  private readonly copied = new Map<string, number>();

  constructor(private readonly model: Model) {}

  /**
   * Copies an accessor of the model, unless it was before.
   * @param use What it is for, which decides how its data is laid out.
   * @returns Its index in the new file.
   */
  accessor(index: number, use: 'vertices' | 'indices' | 'other'): number {
    const key = `${index}:${use}`;
    const known = this.copied.get(key);
    if (known !== undefined) return known;
    const source = this.model.json.accessors?.[index];
    const packed = accessorBytes(this.model, index);
    if (!source) throw new ModelError('It is damaged: some of its data is missing.');
    const { elementBytes } = layoutOf(source);
    // Each vertex has to start at a multiple of 4 bytes.
    const stride = use === 'vertices' ? pad(elementBytes) : elementBytes;
    const bytes = stride === elementBytes ? packed : spread(packed, elementBytes, stride);
    const { componentType, normalized, count, type } = source;
    const range =
      source.min && source.max ? { min: source.min, max: source.max } : rangeOf(source, packed);
    this.accessors.push({
      bufferView: this.bufferViews.length,
      componentType,
      ...(normalized ? { normalized } : {}),
      count,
      type,
      ...range,
    });
    this.bufferViews.push({
      buffer: 0,
      byteOffset: this.length,
      byteLength: bytes.length,
      ...(stride === elementBytes ? {} : { byteStride: stride }),
      ...(use === 'vertices' ? { target: ARRAY_BUFFER } : {}),
      ...(use === 'indices' ? { target: ELEMENT_ARRAY_BUFFER } : {}),
    });
    this.add(bytes);
    const result = this.accessors.length - 1;
    this.copied.set(key, result);
    return result;
  }

  /** @param json Everything but the accessors and buffers, which this adds. */
  build(json: Omit<Gltf, 'accessors' | 'bufferViews' | 'buffers'>): Uint8Array {
    return writeGlb(
      { ...json, accessors: this.accessors, bufferViews: this.bufferViews },
      this.chunks,
    );
  }

  private add(bytes: Uint8Array): void {
    this.chunks.push(bytes);
    this.length += bytes.length;
    const padding = pad(this.length) - this.length;
    if (padding > 0) this.chunks.push(new Uint8Array(padding));
    this.length += padding;
  }
}

/** Writes a GLB file. Its `buffers` are set to the one buffer in `chunks`. */
export function writeGlb(json: Gltf, chunks: readonly Uint8Array[]): Uint8Array {
  const binaryLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const full = {
    ...json,
    asset: { generator: 'Easel', version: '2.0' },
    ...(binaryLength > 0 ? { buffers: [{ byteLength: binaryLength }] } : {}),
  };
  const text = new TextEncoder().encode(JSON.stringify(full));
  const jsonLength = pad(text.length);
  const binaryPadded = pad(binaryLength);
  const length = 20 + jsonLength + (binaryLength > 0 ? 8 + binaryPadded : 0);
  const result = new Uint8Array(length);
  const view = viewOf(result);
  view.setUint32(0, GLB_MAGIC, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, length, true);
  view.setUint32(12, jsonLength, true);
  view.setUint32(16, JSON_CHUNK, true);
  result.fill(0x20, 20, 20 + jsonLength);
  result.set(text, 20);
  if (binaryLength === 0) return result;
  let offset = 20 + jsonLength;
  view.setUint32(offset, binaryPadded, true);
  view.setUint32(offset + 4, BINARY_CHUNK, true);
  offset += 8;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

/** The next multiple of 4. */
function pad(length: number): number {
  return Math.ceil(length / 4) * 4;
}

function spread(packed: Uint8Array, elementBytes: number, stride: number): Uint8Array {
  const count = packed.length / elementBytes;
  const result = new Uint8Array(count * stride);
  for (let i = 0; i < count; i++) {
    result.set(packed.subarray(i * elementBytes, (i + 1) * elementBytes), i * stride);
  }
  return result;
}

/** The smallest and largest values, for accessors that should have had them. Only of floats. */
function rangeOf(accessor: GltfAccessor, packed: Uint8Array): { min?: number[]; max?: number[] } {
  const { components } = layoutOf(accessor);
  if (accessor.componentType !== FLOAT || accessor.count === 0 || components > 4) return {};
  const view = viewOf(packed);
  const min = new Array<number>(components).fill(Infinity);
  const max = new Array<number>(components).fill(-Infinity);
  for (let i = 0; i < accessor.count * components; i++) {
    const value = view.getFloat32(i * 4, true);
    const c = i % components;
    min[c] = Math.min(min[c] ?? value, value);
    max[c] = Math.max(max[c] ?? value, value);
  }
  return { min, max };
}
