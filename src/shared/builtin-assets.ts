/**
 * Assets that ship with the editor and can be used in any project.
 * Shared by the main process (menus) and the editor UI.
 */

/** PlayCanvas render primitive types the editor exposes. */
export type BuiltinPrimitive =
  'box' | 'sphere' | 'capsule' | 'cylinder' | 'cone' | 'plane' | 'torus';

export interface BuiltinMesh {
  /** Asset reference stored in scene files, e.g. `builtin:cube`. */
  ref: string;
  /** Name shown in the editor, also used as the default GameObject name. */
  name: string;
  primitive: BuiltinPrimitive;
}

export const BUILTIN_MESHES: readonly BuiltinMesh[] = [
  { ref: 'builtin:cube', name: 'Cube', primitive: 'box' },
  { ref: 'builtin:sphere', name: 'Sphere', primitive: 'sphere' },
  { ref: 'builtin:capsule', name: 'Capsule', primitive: 'capsule' },
  { ref: 'builtin:cylinder', name: 'Cylinder', primitive: 'cylinder' },
  { ref: 'builtin:cone', name: 'Cone', primitive: 'cone' },
  { ref: 'builtin:plane', name: 'Plane', primitive: 'plane' },
  { ref: 'builtin:torus', name: 'Torus', primitive: 'torus' },
];

export function findBuiltinMesh(ref: string): BuiltinMesh | undefined {
  return BUILTIN_MESHES.find((mesh) => mesh.ref === ref);
}
