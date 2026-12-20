import { Component, omitDefaults, readEnabled, readLayers, type ComponentData } from '../component';
import { isVec3, type Vec3 } from '../math';

/** A box that decides whether a mesh is in view, in the space of the object. */
export interface MeshBounds {
  center: Vec3;
  /** From the center to the sides. */
  halfExtents: Vec3;
}

export interface MeshRendererProps {
  castShadows: boolean;
  receiveShadows: boolean;
  lightmapped: boolean;
  batchGroup: string | null;
  layers: string[];
  [key: string]: unknown;
  /** `builtin:cube`, or the path of a mesh of the project below `public`. */
  mesh: string;
  /** The path of the material for each part of the mesh. Null, or no entry, is the default one. */
  materials: (string | null)[];
  /**
   * Id of the object to look for the bones of a skinned mesh in, itself included. Null looks in the
   * closest object around this one that has them all.
   */
  rootBone: string | null;
  /** Used instead of the box around the mesh. Null for the mesh's own. */
  bounds: MeshBounds | null;
  /** False hides the mesh in the game and in the scene view. */
  enabled: boolean;
}

export interface MeshRendererData extends ComponentData, Partial<MeshRendererProps> {
  type: 'mesh-renderer';
  mesh: string;
}

/** The fields that files leave out while they have these values. */
const OPTIONAL_FIELDS = {
  castShadows: true,
  receiveShadows: true,
  lightmapped: false,
  batchGroup: null,
  layers: ['World'],
  materials: [],
  rootBone: null,
  bounds: null,
  enabled: true,
};

/**
 * Draws a mesh at the GameObject's transform. Its shape is also what you click to select
 * the GameObject in the scene view.
 */
export class MeshRendererComponent extends Component<MeshRendererProps> {
  static readonly type = 'mesh-renderer';
  readonly type = MeshRendererComponent.type;

  constructor(mesh = 'builtin:cube', props: Partial<MeshRendererProps> = {}) {
    super({ mesh, ...OPTIONAL_FIELDS, ...props });
  }

  get mesh(): string {
    return this.getProperty('mesh');
  }
  get materials(): readonly (string | null)[] {
    return this.getProperty('materials');
  }
  get rootBone(): string | null {
    return this.getProperty('rootBone');
  }
  get bounds(): Readonly<MeshBounds> | null {
    return this.getProperty('bounds');
  }

  setMesh(mesh: string, source?: unknown): void {
    this.setProperties({ mesh }, source);
  }

  /** The material of one part of the mesh. */
  materialAt(slot: number): string | null {
    return this.materials[slot] ?? null;
  }

  setMaterial(slot: number, material: string | null, source?: unknown): void {
    const materials = [...this.materials];
    while (materials.length <= slot) materials.push(null);
    materials[slot] = material;
    // Empty places at the end mean the same as none, and would count as an override of a prefab.
    while (materials.length > 0 && materials.at(-1) === null) materials.pop();
    this.setProperties({ materials }, source);
  }

  override toJSON(): MeshRendererData {
    return omitDefaults(this.allProperties(), OPTIONAL_FIELDS) as MeshRendererData;
  }

  static fromJSON(data: ComponentData): MeshRendererComponent {
    const { batchGroup = null } = data;
    if (batchGroup !== null && (typeof batchGroup !== 'string' || !batchGroup.trim())) {
      throw new TypeError('mesh-renderer.batchGroup must be a non-empty name or null');
    }
    const { mesh, materials = [], rootBone = null, bounds = null } = data;
    if (typeof mesh !== 'string' || mesh.length === 0) {
      throw new TypeError('mesh-renderer.mesh must be a non-empty string');
    }
    if (!isMaterialList(materials)) {
      throw new TypeError('mesh-renderer.materials must be a list of paths and nulls');
    }
    if (rootBone !== null && typeof rootBone !== 'string') {
      throw new TypeError('mesh-renderer.rootBone must be the id of an object, or null');
    }
    if (bounds !== null && !isBounds(bounds)) {
      throw new TypeError('mesh-renderer.bounds must have a center and halfExtents, or be null');
    }
    return new MeshRendererComponent(mesh, {
      batchGroup,
      layers: readLayers(data),
      castShadows: data['castShadows'] !== false,
      receiveShadows: data['receiveShadows'] !== false,
      lightmapped: data['lightmapped'] === true,
      materials,
      rootBone,
      bounds: bounds && { center: bounds.center, halfExtents: bounds.halfExtents },
      enabled: readEnabled(data),
    });
  }
}

function isMaterialList(value: unknown): value is (string | null)[] {
  return Array.isArray(value) && value.every((v) => v === null || typeof v === 'string');
}

function isBounds(value: unknown): value is MeshBounds {
  if (typeof value !== 'object' || value === null) return false;
  const { center, halfExtents } = value as Record<string, unknown>;
  return isVec3(center) && isVec3(halfExtents) && halfExtents.every((n) => n >= 0);
}
