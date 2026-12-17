/**
 * The types of the files that the Easel editor writes: `*.scene.json` and `*.prefab.json`. They
 * let a code editor complete and check what `load-scene.js` and your own code do with them.
 * See docs/scene-format.md of Easel for what every field means.
 */

type Vec3Array = [number, number, number];
type ColorArray = [number, number, number, number];

export interface EaselTransform {
  type: 'transform';
  /** Relative to the parent, in metres. */
  position?: Vec3Array;
  /** Euler angles in degrees, relative to the parent. */
  rotation?: Vec3Array;
  scale?: Vec3Array;
}

export type EaselMesh =
  | 'builtin:cube'
  | 'builtin:sphere'
  | 'builtin:capsule'
  | 'builtin:cylinder'
  | 'builtin:cone'
  | 'builtin:plane'
  | 'builtin:torus';

export interface EaselMeshRenderer {
  type: 'mesh-renderer';
  enabled?: boolean;
  mesh: EaselMesh;
}

export interface EaselCamera {
  type: 'camera';
  enabled?: boolean;
  /** Vertical field of view in degrees, for perspective cameras. */
  fov?: number;
  near?: number;
  far?: number;
  projection?: 'perspective' | 'orthographic';
  /** Half of the height seen, for orthographic cameras. */
  orthoHeight?: number;
  /** `[r, g, b, a]`, each from 0 to 1. */
  clearColor?: ColorArray;
  clearColorBuffer?: boolean;
  clearDepthBuffer?: boolean;
  clearStencilBuffer?: boolean;
  /** `[x, y, width, height]` of the part of the window it draws in, from the bottom left. */
  rect?: [number, number, number, number];
  priority?: number;
  frustumCulling?: boolean;
}

/**
 * A script on an object. The `attributes` are stored the way PlayCanvas stores them, such as
 * `[0, 1, 0]` for a `vec3`.
 */
export interface EaselScript {
  type: `script:${string}`;
  enabled?: boolean;
  attributes?: Record<string, unknown>;
}

export type EaselComponent = EaselTransform | EaselMeshRenderer | EaselCamera | EaselScript;

export interface EaselObject {
  /** Unique in the file. The game uses it as `entity.guid`; entity attributes refer to it. */
  id: string;
  name: string;
  /** The `id` of the parent, or null at the top. */
  parent: string | null;
  /** False switches the object and all of its children off. */
  enabled?: boolean;
  tags?: string[];
  /** Only on the objects of a prefab instance. */
  prefab?: { id: string; object: string; overrides?: string[]; removed?: string[] };
  components: EaselComponent[];
}

/** What the game needs to know to turn the stored value of a script attribute into the real one. */
export interface EaselAttributeType {
  type:
    | 'boolean'
    | 'number'
    | 'string'
    | 'vec2'
    | 'vec3'
    | 'vec4'
    | 'rgb'
    | 'rgba'
    | 'entity'
    | 'asset'
    | 'curve'
    | 'json';
  array?: boolean;
  /** The fields of a `json` attribute. */
  schema?: (EaselAttributeType & { name: string; default?: unknown })[];
}

export interface EaselScriptSchema {
  attributes: Record<string, EaselAttributeType>;
}

/** The attribute types of every script a file uses, by the name of the script. */
export type EaselScriptSchemas = Record<string, EaselScriptSchema>;

export interface EaselScene {
  format: 'easel-scene';
  version: 1;
  name: string;
  scripts?: EaselScriptSchemas;
  /** Parents come before their children. */
  objects: EaselObject[];
}

export interface EaselPrefab {
  format: 'easel-prefab';
  version: 1;
  scripts?: EaselScriptSchemas;
  /** The first one is the root, whose `parent` is null. */
  objects: EaselObject[];
}
