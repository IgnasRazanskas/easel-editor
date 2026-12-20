import { lightSettings } from '../../../../main/projects/template/src/easel/lighting.js';
import { Component, omitDefaults, readEnabled, readLayers, type ComponentData } from '../component';

const defaults = { ...lightSettings(), enabled: true, layers: ['World'] };

/** The object's transform gives the light's position, direction and area. */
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
    return new LightComponent({
      ...lightSettings(data),
      enabled: readEnabled(data),
      layers: readLayers(data),
    });
  }
}
