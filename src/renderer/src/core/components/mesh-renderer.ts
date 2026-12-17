import { Component, omitEnabledWhenOn, readEnabled, type ComponentData } from '../component';

export interface MeshRendererProps {
  [key: string]: unknown;
  /** Asset reference, e.g. `builtin:cube`. */
  mesh: string;
  /** False hides the mesh in the game and in the scene view. */
  enabled: boolean;
}

export interface MeshRendererData extends ComponentData, MeshRendererProps {
  type: 'mesh-renderer';
}

/**
 * Draws a mesh at the GameObject's transform. Its shape is also what you click to select
 * the GameObject in the scene view.
 */
export class MeshRendererComponent extends Component<MeshRendererProps> {
  static readonly type = 'mesh-renderer';
  readonly type = MeshRendererComponent.type;

  constructor(mesh = 'builtin:cube', enabled = true) {
    super({ mesh, enabled });
  }

  get mesh(): string {
    return this.getProperty('mesh');
  }

  setMesh(mesh: string, source?: unknown): void {
    this.setProperties({ mesh }, source);
  }

  override toJSON(): MeshRendererData {
    return omitEnabledWhenOn(super.toJSON() as MeshRendererData);
  }

  static fromJSON(data: ComponentData): MeshRendererComponent {
    const mesh = data['mesh'];
    if (typeof mesh !== 'string' || mesh.length === 0) {
      throw new TypeError('mesh-renderer.mesh must be a non-empty string');
    }
    return new MeshRendererComponent(mesh, readEnabled(data));
  }
}
