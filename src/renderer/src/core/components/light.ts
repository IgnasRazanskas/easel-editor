import { Component, omitDefaults, readEnabled, readLayers, type ComponentData } from '../component';

const defaults = { enabled: true, layers: ['World'] };

/** A directional light. The object's rotation gives its direction. */
export class LightComponent extends Component<typeof defaults> {
  static readonly type = 'light';
  readonly type = LightComponent.type;

  constructor(props: Partial<typeof defaults> = {}) {
    super({ ...defaults, ...props });
  }

  override toJSON(): ComponentData {
    return omitDefaults(this.allProperties(), defaults);
  }

  static fromJSON(data: ComponentData): LightComponent {
    return new LightComponent({ enabled: readEnabled(data), layers: readLayers(data) });
  }
}
