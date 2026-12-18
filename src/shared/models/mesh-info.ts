import type { Gltf } from './gltf';

/** What the beginning of a mesh file says about it, without reading its vertices. */
export interface MeshInfo {
  /** Below `public`. */
  path: string;
  /** The names of its slots, each of which gets a material. */
  slots: string[];
  /** The names of the bones that deform it. None if it is not skinned. */
  bones: string[];
  /** The box around it. Null if the file does not say. */
  bounds: { center: [number, number, number]; halfExtents: [number, number, number] } | null;
}

/** How much of a GLB file to read first, to know where the part that describes it ends. */
export const GLB_HEADER_BYTES = 20;

/** How many bytes of a GLB file describe what is in it, given its first {@link GLB_HEADER_BYTES}. */
export function glbDescriptionEnd(header: Uint8Array): number {
  const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
  return header.length < GLB_HEADER_BYTES ? 0 : GLB_HEADER_BYTES + view.getUint32(12, true);
}

export function meshInfo(json: Gltf): Omit<MeshInfo, 'path'> {
  const { accessors = [], materials = [], meshes = [], nodes = [], skins = [] } = json;
  const primitives = meshes[0]?.primitives ?? [];
  const slots = primitives.map(({ material }, i) => {
    const name = material === undefined ? '' : materials[material]?.name;
    return name || `Slot ${i + 1}`;
  });

  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const { attributes } of primitives) {
    const position = accessors[attributes['POSITION'] ?? -1];
    for (const i of [0, 1, 2]) {
      min[i] = Math.min(min[i]!, position?.min?.[i] ?? Infinity);
      max[i] = Math.max(max[i]!, position?.max?.[i] ?? -Infinity);
    }
  }
  const half = (i: number): number => (max[i]! - min[i]!) / 2;
  const isKnown = [...min, ...max].every(Number.isFinite);
  return {
    slots,
    bones: (skins[0]?.joints ?? []).map((joint) => nodes[joint]?.name ?? ''),
    bounds: isKnown
      ? {
          center: [min[0]! + half(0), min[1]! + half(1), min[2]! + half(2)],
          halfExtents: [half(0), half(1), half(2)],
        }
      : null,
  };
}
