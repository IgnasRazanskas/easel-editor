import { networkSettings } from '../../../../main/projects/template/src/easel/network-settings.js';
import { Component, omitDefaults, readEnabled, type ComponentData } from '../component';

const networkDefaults = { ...networkSettings(), enabled: true };

export class NetworkObjectComponent extends Component<typeof networkDefaults> {
  static readonly type = 'network-object';
  readonly type = NetworkObjectComponent.type;

  constructor(props: Partial<typeof networkDefaults> = {}) {
    super({ ...networkDefaults, ...props });
  }

  override toJSON(): ComponentData {
    return omitDefaults(this.allProperties(), networkDefaults);
  }

  static fromJSON(data: ComponentData): NetworkObjectComponent {
    return new NetworkObjectComponent({ ...networkSettings(data), enabled: readEnabled(data) });
  }
}
