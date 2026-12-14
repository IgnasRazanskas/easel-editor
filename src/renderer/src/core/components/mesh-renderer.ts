import { Component, type ComponentData } from '../component';

export interface MeshRendererData extends ComponentData {
  type: 'mesh-renderer';
  /** Asset reference, e.g. `builtin:cube`. */
  mesh: string;
}

/**
 * Draws a mesh at the GameObject's transform. Its shape is also what you click to select
 * the GameObject in the scene view.
 */
export class MeshRendererComponent extends Component {
  static readonly type = 'mesh-renderer';
  readonly type = MeshRendererComponent.type;

  private _mesh: string;

  constructor(mesh = 'builtin:cube') {
    super();
    this._mesh = mesh;
  }

  get mesh(): string {
    return this._mesh;
  }

  setMesh(mesh: string, source?: unknown): void {
    if (mesh === this._mesh) return;
    this._mesh = mesh;
    this.changed(source);
  }

  toJSON(): MeshRendererData {
    return { type: 'mesh-renderer', mesh: this._mesh };
  }

  static fromJSON(data: ComponentData): MeshRendererComponent {
    const mesh = data['mesh'];
    if (typeof mesh !== 'string' || mesh.length === 0) {
      throw new TypeError('mesh-renderer.mesh must be a non-empty string');
    }
    return new MeshRendererComponent(mesh);
  }
}
