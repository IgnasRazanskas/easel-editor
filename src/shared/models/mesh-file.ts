import { writeGlb, type GltfAccessor, type GltfBufferView } from './gltf';

/** Triangles, of which the front is the side from where the corners go counterclockwise. */
export interface MeshTriangles {
  /** Three numbers for each vertex. */
  positions: ArrayLike<number>;
  /** Three for each triangle. */
  indices: ArrayLike<number>;
  /** Three numbers for each vertex. Without them, every triangle is flat. */
  normals?: ArrayLike<number>;
  /** Two numbers for each vertex. */
  uvs?: ArrayLike<number>;
  /**
   * The slot for a material of each triangle, counted from 0 without leaving one out. All are in one
   * slot by default.
   */
  slots?: ArrayLike<number>;
}

const FLOAT = 5126;
const UNSIGNED_INT = 5125;

/**
 * Writes a file like those that splitting a model makes: one mesh, with a part for each slot for a
 * material.
 * Throws an error that says what is wrong with the triangles.
 */
export function writeMeshFile(name: string, mesh: MeshTriangles): Uint8Array {
  check(mesh);
  const { positions, indices, normals, uvs } = mesh.normals ? mesh : flat(mesh);
  const accessors: GltfAccessor[] = [];
  const bufferViews: GltfBufferView[] = [];
  const chunks: Uint8Array[] = [];
  let byteOffset = 0;
  /** Every number has four bytes, so that all of it stays aligned. */
  const add = (
    numbers: Float32Array | Uint32Array,
    accessor: Pick<GltfAccessor, 'componentType' | 'type' | 'min' | 'max'>,
    components: number,
  ): number => {
    const { byteLength } = numbers;
    chunks.push(new Uint8Array(numbers.buffer, numbers.byteOffset, byteLength));
    const bufferView = bufferViews.push({ buffer: 0, byteOffset, byteLength }) - 1;
    byteOffset += byteLength;
    return accessors.push({ bufferView, count: numbers.length / components, ...accessor }) - 1;
  };
  const floats = (values: ArrayLike<number>, components: 2 | 3, range: object = {}): number =>
    add(
      Float32Array.from(values),
      { componentType: FLOAT, type: `VEC${components}`, ...range },
      components,
    );

  const attributes = {
    POSITION: floats(positions, 3, rangeOf(positions)),
    NORMAL: floats(normals!, 3),
    ...(uvs ? { TEXCOORD_0: floats(uvs, 2) } : {}),
  };
  const slots = Array.from({ length: indices.length / 3 }, (_, i) => mesh.slots?.[i] ?? 0);
  const primitives = [...new Set(slots)]
    .sort((a, b) => a - b)
    .map((slot) => ({
      attributes,
      indices: add(
        Uint32Array.from(Array.from(indices).filter((_, i) => slots[Math.floor(i / 3)] === slot)),
        { componentType: UNSIGNED_INT, type: 'SCALAR' },
        1,
      ),
    }));
  return writeGlb(
    {
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ name, mesh: 0 }],
      meshes: [{ name, primitives }],
      accessors,
      bufferViews,
    },
    chunks,
  );
}

function check({ positions, indices, normals, uvs, slots }: MeshTriangles): void {
  const vertices = positions.length / 3;
  if (vertices === 0 || indices.length === 0) throw new Error('A mesh needs a triangle.');
  if (!Number.isInteger(vertices)) throw new Error('A mesh needs 3 numbers for each position.');
  if (indices.length % 3 !== 0) throw new Error('A mesh needs 3 indices for each triangle.');
  if (normals && normals.length !== positions.length) {
    throw new Error('A mesh needs 3 numbers of normals for each position.');
  }
  if (uvs && uvs.length !== vertices * 2) {
    throw new Error('A mesh needs 2 numbers of uvs for each position.');
  }
  if (slots) {
    if (slots.length !== indices.length / 3) {
      throw new Error('A mesh needs a number of slots for each triangle.');
    }
    // The materials of a Mesh Renderer are found by counting the parts of the mesh.
    const used = new Set(Array.from(slots));
    for (let slot = 0; slot < used.size; slot++) {
      if (!used.has(slot)) throw new Error(`A mesh needs a triangle in slot ${slot}.`);
    }
  }
  for (const list of [positions, normals, uvs]) {
    if (list && !Array.from(list).every(Number.isFinite)) {
      throw new Error('A mesh has a number that is not finite.');
    }
  }
  const isVertex = (index: number): boolean =>
    Number.isInteger(index) && index >= 0 && index < vertices;
  if (!Array.from(indices).every(isVertex)) {
    throw new Error('A mesh has an index of a vertex that it does not have.');
  }
}

/** Gives every triangle corners of its own, with the normal of the triangle. */
function flat({ positions, indices, uvs }: MeshTriangles): MeshTriangles {
  const pick = (values: ArrayLike<number>, size: number): Float32Array =>
    Float32Array.from(
      { length: indices.length * size },
      (_, i) => values[indices[Math.floor(i / size)]! * size + (i % size)]!,
    );
  const corners = pick(positions, 3);
  const normals = new Float32Array(corners.length);
  for (let i = 0; i < corners.length; i += 9) {
    const side = (corner: number): number[] =>
      [0, 1, 2].map((axis) => corners[i + corner * 3 + axis]! - corners[i + axis]!);
    const [ux, uy, uz] = side(1) as [number, number, number];
    const [vx, vy, vz] = side(2) as [number, number, number];
    const normal = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const length = Math.hypot(...normal) || 1;
    for (let j = 0; j < 9; j++) normals[i + j] = normal[j % 3]! / length;
  }
  return {
    positions: corners,
    indices: Uint32Array.from(indices, (_, i) => i),
    normals,
    ...(uvs ? { uvs: pick(uvs, 2) } : {}),
  };
}

function rangeOf(positions: ArrayLike<number>): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  // As they are in the file, which has less precise numbers.
  Float32Array.from(positions).forEach((value, i) => {
    min[i % 3] = Math.min(min[i % 3]!, value);
    max[i % 3] = Math.max(max[i % 3]!, value);
  });
  return { min, max };
}
