import { describe, expect, it } from 'vitest';
import { writeMeshFile } from './mesh-file';
import { meshInfo } from './mesh-info';
import type { Gltf } from './gltf';

/** Two triangles that share an edge, facing up. */
const square = {
  positions: [0, 1, 0, 0, 1, 2, 2, 1, 2, 2, 1, 0],
  indices: [0, 1, 2, 0, 2, 3],
  uvs: [0, 0, 0, 1, 1, 1, 1, 0],
};

function read(file: Uint8Array): { json: Gltf; values: (accessor: number) => number[] } {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const jsonLength = view.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(file.slice(20, 20 + jsonLength))) as Gltf;
  const values = (index: number): number[] => {
    const { bufferView, componentType } = json.accessors![index]!;
    const { byteOffset = 0, byteLength } = json.bufferViews![bufferView!]!;
    const start = 20 + jsonLength + 8 + byteOffset;
    const { buffer } = file.slice(start, start + byteLength);
    return [...(componentType === 5126 ? new Float32Array(buffer) : new Uint32Array(buffer))];
  };
  return { json, values };
}

describe('writeMeshFile', () => {
  it('gives triangles without normals corners of their own', () => {
    const { json, values } = read(writeMeshFile('Floor', square));
    const { attributes, indices } = json.meshes![0]!.primitives[0]!;
    expect(values(attributes['POSITION']!)).toHaveLength(18);
    expect(values(attributes['NORMAL']!)).toEqual(Array(6).fill([0, 1, 0]).flat());
    expect(values(attributes['TEXCOORD_0']!)).toEqual([0, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 0]);
    expect(values(indices!)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(meshInfo(json)).toEqual({
      slots: ['Slot 1'],
      bones: [],
      bounds: { center: [1, 1, 1], halfExtents: [1, 0, 1] },
    });
  });

  it('keeps the vertices and normals it gets', () => {
    const normals = [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0];
    const { json, values } = read(writeMeshFile('Floor', { ...square, normals }));
    const { attributes, indices } = json.meshes![0]!.primitives[0]!;
    expect(values(attributes['POSITION']!)).toEqual(square.positions);
    expect(values(attributes['NORMAL']!)).toEqual(normals);
    expect(values(indices!)).toEqual(square.indices);
  });

  it('makes a part for each slot, in their order', () => {
    const { json, values } = read(writeMeshFile('Floor', { ...square, slots: [1, 0] }));
    const { primitives } = json.meshes![0]!;
    expect(primitives.map(({ indices }) => values(indices!))).toEqual([
      [3, 4, 5],
      [0, 1, 2],
    ]);
    expect(meshInfo(json).slots).toEqual(['Slot 1', 'Slot 2']);
  });

  it.each([
    [{ positions: [], indices: [] }, 'needs a triangle'],
    [{ positions: [0, 0], indices: [0, 0, 0] }, '3 numbers for each position'],
    [{ ...square, indices: [0, 1] }, '3 indices'],
    [{ ...square, indices: [0, 1, 4] }, 'does not have'],
    [{ ...square, normals: [0, 1, 0] }, 'normals'],
    [{ ...square, uvs: [0] }, 'uvs'],
    [{ ...square, slots: [0] }, 'slots for each'],
    [{ ...square, slots: [0, 2] }, 'in slot 1'],
    [{ ...square, positions: square.positions.with(3, NaN) }, 'not finite'],
  ])('refuses triangles that cannot be drawn (%#)', (mesh, reason) => {
    expect(() => writeMeshFile('Floor', mesh)).toThrow(reason);
  });
});
