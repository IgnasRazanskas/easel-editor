/**
 * The types of the files that the Easel editor writes: `*.scene.json`, `*.prefab.json`,
 * `*.material.json`, `*.postprocessing.json`, `*.animgraph.json`, `*.sprite.json`,
 * `anim-events.json`, `font-settings.json` and `texture-settings.json`. They let a code editor complete
 * and check what `load-scene.js` and your own code do with them.
 * See docs/scene-format.md and docs/assets.md of Easel for what every field means.
 */

import type { AnimTrack, Entity, Vec3 } from 'playcanvas';
import type { LightSettings, SceneSettings } from './lighting.js';
import type { ParticleSettings } from './particles.js';
import type { PostProcessingChange } from './post-processing-settings.js';
import type { SpriteSettings } from './sprites.js';
import type { UiSettings } from './world-ui.js';
import type {
  CharacterSettings,
  ColliderSettings,
  JointSettings,
  RigidbodySettings,
} from './physics-settings.js';

/** What a script gets for an Entity attribute that names a prefab. */
export interface EaselPrefabReference extends Entity {
  /** Path of the prefab below `public`. */
  prefab: string;
  /** Adds the prefab to the game, like `addPrefab`. */
  instantiate(options?: {
    parent?: Entity;
    position?: Vec3;
    prepare?: (entity: Entity) => void;
  }): Promise<Entity>;
}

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

/** A built-in shape, or the path of a `.mesh.glb` file below `public`. */
export type EaselMesh =
  | `${string}.mesh.glb`
  | 'builtin:cube'
  | 'builtin:sphere'
  | 'builtin:capsule'
  | 'builtin:cylinder'
  | 'builtin:cone'
  | 'builtin:plane'
  | 'builtin:torus';

export interface EaselMeshRenderer {
  batchGroup?: string | null;
  layers?: string[];
  type: 'mesh-renderer';
  castShadows?: boolean;
  receiveShadows?: boolean;
  lightmapped?: boolean;
  enabled?: boolean;
  mesh: EaselMesh;
  /** Path of the `.material.json` for each slot of the mesh. Null is the default material. */
  materials?: (string | null)[];
  /** The `id` of the object that the bones of a skinned mesh are in. */
  rootBone?: string | null;
  /** The box that decides whether the mesh is in view, instead of the one around the mesh. */
  bounds?: { center: Vec3Array; halfExtents: Vec3Array } | null;
}

/** Plays animation clips on the objects below its own. */
export interface EaselAnim {
  type: 'anim';
  enabled?: boolean;
  /** Path of a `.anim.glb` file. Not used if there is a graph. */
  clip?: string | null;
  /** Path of a `.animgraph.json` file. */
  graph?: string | null;
  speed?: number;
  loop?: boolean;
  /** False waits until a script sets `entity.anim.playing = true`. */
  autoplay?: boolean;
}

export interface EaselSoundSlot {
  /** Path of an audio file below `public`. */
  audio?: string | null;
  volume?: number;
  pitch?: number;
  loop?: boolean;
  autoplay?: boolean;
  refDistance?: number;
  maxDistance?: number;
  rollOffFactor?: number;
}

export interface EaselSound {
  type: 'sound';
  enabled?: boolean;
  /** Enables 3D positioning for all slots. */
  positional?: boolean;
  slots?: Record<string, EaselSoundSlot>;
}

export interface EaselAudioListener {
  type: 'audio-listener';
  enabled?: boolean;
}

export interface EaselParticleSystem extends Partial<ParticleSettings> {
  type: 'particle-system';
  enabled?: boolean;
  layers?: string[];
}

export type EaselUi = {
  [K in keyof UiSettings]: { type: K } & Partial<UiSettings[K]>;
}[keyof UiSettings];

export interface EaselSprite extends Partial<SpriteSettings> {
  type: 'sprite';
  enabled?: boolean;
  layers?: string[];
}

export interface EaselGSplat {
  type: 'gsplat';
  /** Path of a Gaussian splat file below `public`. */
  asset?: string | null;
  castShadows?: boolean;
  layers?: string[];
  enabled?: boolean;
}

export interface EaselCamera {
  layers?: string[];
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
  /** Path of a `.postprocessing.json` file. */
  postProcessing?: string | null;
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

/**
 * A component that a linked package adds, such as `inventory:container`. Its fields are next to
 * `type`, stored like the attributes of scripts. Those that have their default are left out. The
 * types that were a part of Easel before they were in a package have no name in front.
 */
export interface EaselPackageComponent {
  type: `${string}:${string}` | 'network-object';
  enabled?: boolean;
  [field: string]: unknown;
}

export interface EaselLight extends Partial<LightSettings> {
  type: 'light';
  layers?: string[];
  enabled?: boolean;
}

export type EaselComponent =
  | ({ type: 'collider'; enabled?: boolean } & Partial<ColliderSettings>)
  | ({ type: 'rigidbody'; enabled?: boolean } & Partial<RigidbodySettings>)
  | ({ type: 'joint'; enabled?: boolean } & Partial<JointSettings>)
  | ({ type: 'character-controller'; enabled?: boolean } & Partial<CharacterSettings>)
  | EaselTransform
  | EaselMeshRenderer
  | EaselAnim
  | EaselCamera
  | EaselLight
  | EaselSound
  | EaselAudioListener
  | EaselParticleSystem
  | EaselSprite
  | EaselUi
  | EaselGSplat
  | EaselScript
  | EaselPackageComponent;

export interface EaselObject {
  /** Unique in the file. The game uses it as `entity.guid`; entity attributes refer to it. */
  id: string;
  name: string;
  /** The `id` of the parent, or null at the top. */
  parent: string | null;
  /** False switches the object and all of its children off. */
  enabled?: boolean;
  tags?: string[];
  /**
   * True if it never moves, with everything in it, so that its mesh can be merged with others. False
   * leaves an object out that is in a static one.
   */
  static?: boolean;
  /** Marks the object in the scene view of the editor. Play and builds leave it out. */
  sceneIcon?: { icon: string; color: string };
  /** Colors the row of the object in the Hierarchy of the editor. Play and builds leave it out. */
  hierarchyColor?: string;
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
  /** Marked `@required`: the game logs an error if there is no value. */
  required?: boolean;
  /** The fields of a `json` attribute. */
  schema?: (EaselAttributeType & { name: string; default?: unknown })[];
}

export interface EaselScriptSchema {
  attributes: Record<string, EaselAttributeType>;
}

/** The attribute types of every script a file uses, by the name of the script. */
export type EaselScriptSchemas = Record<string, EaselScriptSchema>;

export interface EaselScene {
  settings?: Partial<SceneSettings>;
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

type MapChannel = 'r' | 'g' | 'b' | 'a';

/** What is in a `.material.json` file. All images are paths below `public`. */
export interface EaselMaterial {
  format: 'easel-material';
  version: 1;
  color?: Vec3Array;
  colorMap?: string | null;
  opacity?: number;
  opacityMap?: string | null;
  opacityChannel?: MapChannel;
  normalMap?: string | null;
  normalStrength?: number;
  metalness?: number;
  metalnessMap?: string | null;
  metalnessChannel?: MapChannel;
  gloss?: number;
  glossMap?: string | null;
  glossChannel?: MapChannel;
  glossInvert?: boolean;
  occlusionMap?: string | null;
  occlusionChannel?: MapChannel;
  emissive?: Vec3Array;
  emissiveMap?: string | null;
  emissiveIntensity?: number;
  blend?: 'opaque' | 'alpha' | 'additive' | 'multiply';
  alphaTest?: number;
  twoSided?: boolean;
  unlit?: boolean;
  tiling?: [number, number];
  offset?: [number, number];
  /** The fields of the images that use the second set of texture coordinates. */
  secondUv?: string[];
}

/** What is in a `.postprocessing.json` file. An effect that is not there is off. */
export interface EaselPostProcessing extends PostProcessingChange {
  format: 'easel-post-processing';
  version: 1;
}

/** What is in a `.animgraph.json` file. */
export interface EaselAnimGraph extends EaselAnimStates {
  format: 'easel-anim-graph';
  version: 1;
  parameters: Record<
    string,
    { type: 'boolean' | 'number' | 'integer' | 'trigger'; value?: boolean | number }
  >;
  /** Those above the first one, whose states are the ones of the graph itself. */
  layers?: EaselAnimLayer[];
}

/** Plays states at the same time as the layers before it. */
export interface EaselAnimLayer extends EaselAnimStates {
  /** Not `Base`, which is the first layer. */
  name: string;
  /** From 0 to 1. */
  weight?: number;
  /** `additive` adds to what the layers before it do, instead of replacing that. */
  mode?: 'override' | 'additive';
  /** The names or paths of the objects that it moves, with everything in them. Empty for all. */
  mask?: string[];
}

export interface EaselAnimStates {
  /** The name of the state to begin with. */
  start?: string;
  states: {
    name: string;
    /** Path of a `.anim.glb` file. Not used with a `blend`. */
    clip?: string | null;
    /** Mixes clips by the value of one or two number parameters. */
    blend?: {
      x: string | null;
      y?: string | null;
      clips: { clip: string | null; x: number; y?: number; speed?: number }[];
    };
    speed?: number;
    loop?: boolean;
    /** Where it is in the graph editor. */
    position?: [number, number];
  }[];
  /** The first one whose conditions are met is taken, and those from `Any` after the others. */
  transitions: {
    /** The name of a state, or `Any`. */
    from: string;
    to: string;
    duration?: number;
    exitTime?: number | null;
    conditions?: {
      parameter: string;
      is?: '==' | '!=' | '>' | '>=' | '<' | '<=';
      value?: boolean | number;
    }[];
  }[];
  /** Where `Any` is in the graph editor. */
  anyPosition?: [number, number];
}

/** What is in `anim-events.json`. */
export interface EaselAnimEvents {
  format: 'easel-anim-events';
  version: 1;
  /** By the path of the `.anim.glb` file: what happens in it, and after how many seconds. */
  clips: Record<string, { time: number; name: string }[]>;
}

/** What `entity.anim.on(name, …)` gets for an event in a clip. */
export interface EaselAnimEvent {
  name: string;
  /** Where it is in the clip, in seconds. */
  time: number;
  /** The clip. */
  track: AnimTrack;
  /** The names of the layer and the state that play it. */
  layer: string;
  state: string;
}

/** What is in `font-settings.json`. */
export interface EaselFontSettings {
  format: 'easel-font-settings';
  version: 1;
  /** By the path of the `.ttf` file. */
  fonts: Record<
    string,
    {
      letterSpacing?: number;
      lineSpacing?: number;
      verticalOffset?: number;
      weight?: number;
      kerning?: boolean;
      fallbacks?: string[];
    }
  >;
}

/** What is in `texture-settings.json`. */
export interface EaselTextureSettings {
  format: 'easel-texture-settings';
  version: 1;
  textures: Record<
    string,
    {
      filter?: 'nearest' | 'bilinear' | 'trilinear';
      wrapU?: 'repeat' | 'clamp' | 'mirror';
      wrapV?: 'repeat' | 'clamp' | 'mirror';
      mipmaps?: boolean;
      anisotropy?: number;
      srgb?: boolean | 'auto';
    }
  >;
}
