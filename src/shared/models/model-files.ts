/** A GLB file with one mesh, and its bones if it has any: `Body.mesh.glb`. */
export const MESH_FILE_EXTENSION = 'mesh.glb';

/** A GLB file with one animation clip: `Walk.anim.glb`. */
export const ANIM_FILE_EXTENSION = 'anim.glb';

export function isMeshPath(path: string): boolean {
  return path.endsWith(`.${MESH_FILE_EXTENSION}`);
}

export function isClipPath(path: string): boolean {
  return path.endsWith(`.${ANIM_FILE_EXTENSION}`);
}

/** True for a whole model, which is split into files when it is imported. */
export function isModelPath(path: string): boolean {
  return /\.(?:glb|gltf)$/i.test(path) && !isMeshPath(path) && !isClipPath(path);
}

/** The name of a file that has an extension with a dot in it: `models/Body.mesh.glb` → `Body`. */
export function partName(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  return name.replace(/\.(?:mesh\.glb|anim\.glb|material\.json|animgraph\.json)$/, '');
}
