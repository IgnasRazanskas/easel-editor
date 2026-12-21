import {
  spriteDefaults,
  type SpriteSettings,
} from '../../../../main/projects/template/src/easel/sprites.js';
import { isSpritePath } from '../../../../shared/sprites';
import { Component, omitDefaults, readEnabled, readLayers, type ComponentData } from '../component';

type SpriteProps = SpriteSettings & { enabled: boolean; layers: string[] };
const DEFAULTS: SpriteProps = { ...spriteDefaults, enabled: true, layers: ['World'] };

export class SpriteComponent extends Component<SpriteProps> {
  static readonly type = 'sprite';
  readonly type = SpriteComponent.type;

  constructor(props: Partial<SpriteProps> = {}) {
    super({ ...DEFAULTS, ...props });
  }

  get asset(): string | null {
    return this.getProperty('asset');
  }

  override toJSON(): ComponentData {
    return omitDefaults(this.allProperties(), DEFAULTS);
  }

  static fromJSON(data: ComponentData): SpriteComponent {
    const props = { ...DEFAULTS, enabled: readEnabled(data), layers: readLayers(data) };
    const { asset = null, color = DEFAULTS.color, frame = 0 } = data;
    if (asset !== null && (typeof asset !== 'string' || !isSpritePath(asset)))
      throw new TypeError('sprite.asset must be a .sprite.json path or null');
    if (typeof frame !== 'number' || !Number.isSafeInteger(frame) || frame < 0)
      throw new TypeError('sprite.frame must be a nonnegative integer');
    if (
      !Array.isArray(color) ||
      color.length !== 4 ||
      !color.every((n) => Number.isFinite(n) && n >= 0 && n <= 1)
    )
      throw new TypeError('sprite.color must be four numbers from 0 to 1');
    for (const key of ['animated', 'autoplay', 'loop', 'flipX', 'flipY'] as const) {
      const value = data[key];
      if (value === undefined) continue;
      if (typeof value !== 'boolean') throw new TypeError(`sprite.${key} must be a boolean`);
      props[key] = value;
    }
    for (const key of ['fps', 'width', 'height'] as const) {
      const value = data[key];
      if (value === undefined) continue;
      if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0)
        throw new TypeError(`sprite.${key} must be positive`);
      props[key] = value;
    }
    return new SpriteComponent({ ...props, asset, frame, color: color as SpriteProps['color'] });
  }
}
