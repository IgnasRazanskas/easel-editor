import { Component, omitDefaults, readEnabled, type ComponentData } from '../component';

export interface AnimProps {
  [key: string]: unknown;
  /** Path of the clip to play, below `public`. Not used if there is a graph. */
  clip: string | null;
  /** Path of the animation graph that decides which clip plays. */
  graph: string | null;
  /** How fast everything plays. 1 is as it was made, 0 stands still. */
  speed: number;
  /** Whether the clip starts again at its end. In a graph, each state has its own setting. */
  loop: boolean;
  /** Whether it plays from the start. Otherwise a script starts it. */
  autoplay: boolean;
  enabled: boolean;
}

export interface AnimComponentData extends ComponentData, Partial<AnimProps> {
  type: 'anim';
}

const DEFAULTS: Readonly<AnimProps> = {
  clip: null,
  graph: null,
  speed: 1,
  loop: true,
  autoplay: true,
  enabled: true,
};

/**
 * Plays animation clips on the objects below the GameObject, which clips find by their names. Only
 * in the game: the scene view shows the objects where they are.
 */
export class AnimComponent extends Component<AnimProps> {
  static readonly type = 'anim';
  readonly type = AnimComponent.type;

  constructor(props: Partial<AnimProps> = {}) {
    super({ ...DEFAULTS, ...props });
  }

  get clip(): string | null {
    return this.getProperty('clip');
  }
  get graph(): string | null {
    return this.getProperty('graph');
  }
  get speed(): number {
    return this.getProperty('speed');
  }

  override toJSON(): AnimComponentData {
    return omitDefaults(this.allProperties(), DEFAULTS) as AnimComponentData;
  }

  static fromJSON(data: ComponentData): AnimComponent {
    const { clip = null, graph = null, speed = 1, loop = true, autoplay = true } = data;
    for (const [name, value] of Object.entries({ clip, graph })) {
      if (value === null || (typeof value === 'string' && value !== '')) continue;
      throw new TypeError(`anim.${name} must be the path of a file, or null`);
    }
    if (typeof speed !== 'number' || !Number.isFinite(speed)) {
      throw new TypeError('anim.speed must be a number');
    }
    if (typeof loop !== 'boolean' || typeof autoplay !== 'boolean') {
      throw new TypeError('anim.loop and anim.autoplay must be booleans');
    }
    return new AnimComponent({
      clip: clip as string | null,
      graph: graph as string | null,
      speed,
      loop,
      autoplay,
      enabled: readEnabled(data),
    });
  }
}
