import { Component, omitDefaults, readEnabled, readLayers, type ComponentData } from '../component';

interface GSplatProps {
  [key: string]: unknown;
  asset: string | null;
  castShadows: boolean;
  layers: string[];
  enabled: boolean;
}

const DEFAULTS: GSplatProps = {
  asset: null,
  castShadows: false,
  layers: ['World'],
  enabled: true,
};

/** Displays a Gaussian splat file at the object's transform. */
export class GSplatComponent extends Component<GSplatProps> {
  static readonly type = 'gsplat';
  readonly type = GSplatComponent.type;

  constructor(props: Partial<GSplatProps> = {}) {
    super({ ...DEFAULTS, ...props });
  }

  get asset(): string | null {
    return this.getProperty('asset');
  }

  override toJSON(): ComponentData {
    return omitDefaults(this.allProperties(), DEFAULTS);
  }

  static fromJSON(data: ComponentData): GSplatComponent {
    const { asset = null, castShadows = false } = data;
    if (asset !== null && (typeof asset !== 'string' || !/\.(ply|sog)$/i.test(asset))) {
      throw new TypeError('gsplat.asset must be a .ply or .sog path, or null');
    }
    if (typeof castShadows !== 'boolean')
      throw new TypeError('gsplat.castShadows must be a boolean');
    return new GSplatComponent({
      asset,
      castShadows,
      layers: readLayers(data),
      enabled: readEnabled(data),
    });
  }
}
