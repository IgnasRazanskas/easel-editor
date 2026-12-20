import { isRecord } from '../../../../shared/records';
import { Component, omitDefaults, readEnabled, type ComponentData } from '../component';

export interface SoundSlot {
  audio: string | null;
  volume: number;
  pitch: number;
  loop: boolean;
  autoplay: boolean;
  refDistance: number;
  maxDistance: number;
  rollOffFactor: number;
}

export const DEFAULT_SOUND_SLOT: Readonly<SoundSlot> = {
  audio: null,
  volume: 1,
  pitch: 1,
  loop: false,
  autoplay: false,
  refDistance: 1,
  maxDistance: 10_000,
  rollOffFactor: 1,
};

interface SoundProps {
  [key: string]: unknown;
  enabled: boolean;
  positional: boolean;
  slots: Record<string, SoundSlot>;
}

const SOUND_DEFAULTS = { enabled: true, positional: false, slots: {} };

/** PlayCanvas stores named slots on an ordinary object. */
export function isSoundSlotName(name: string): boolean {
  return name !== '' && name === name.trim() && !Object.hasOwn(Object.prototype, name);
}

export class SoundComponent extends Component<SoundProps> {
  static readonly type = 'sound';
  readonly type = SoundComponent.type;

  constructor(props: Partial<SoundProps> = {}) {
    super({ ...SOUND_DEFAULTS, ...props });
  }

  get slots(): Readonly<Record<string, Readonly<SoundSlot>>> {
    return this.getProperty('slots');
  }

  override toJSON(): ComponentData {
    const data = omitDefaults(this.allProperties(), SOUND_DEFAULTS);
    if (data['slots'] !== undefined) {
      data['slots'] = Object.fromEntries(
        Object.entries(this.slots).map(([name, slot]) => [
          name,
          Object.fromEntries(
            (Object.keys(DEFAULT_SOUND_SLOT) as (keyof SoundSlot)[])
              .filter((key) => slot[key] !== DEFAULT_SOUND_SLOT[key])
              .map((key) => [key, slot[key]]),
          ),
        ]),
      );
    }
    return data;
  }

  static fromJSON(data: ComponentData): SoundComponent {
    const { positional = false, slots = {} } = data;
    if (typeof positional !== 'boolean') throw new TypeError('sound.positional must be a boolean');
    if (!isRecord(slots)) throw new TypeError('sound.slots must be an object');
    return new SoundComponent({
      enabled: readEnabled(data),
      positional,
      slots: Object.fromEntries(
        Object.entries(slots).map(([name, slot]) => [name, readSlot(name, slot)]),
      ),
    });
  }
}

function readSlot(name: string, value: unknown): SoundSlot {
  if (!isSoundSlotName(name)) throw new TypeError(`Invalid sound slot name: "${name}"`);
  const field = `sound.slots[${JSON.stringify(name)}]`;
  if (!isRecord(value)) throw new TypeError(`${field} must be an object`);
  const slot = { ...DEFAULT_SOUND_SLOT, ...value };
  if (slot.audio !== null && (typeof slot.audio !== 'string' || !slot.audio.trim())) {
    throw new TypeError(`${field}.audio must be a non-empty path or null`);
  }
  for (const key of ['loop', 'autoplay'] as const) {
    if (typeof slot[key] !== 'boolean') throw new TypeError(`${field}.${key} must be a boolean`);
  }
  for (const [key, min, max] of [
    ['volume', 0, 1],
    ['pitch', 0.01, Infinity],
    ['refDistance', 0.01, Infinity],
    ['maxDistance', slot.refDistance, Infinity],
    ['rollOffFactor', 0, 1],
  ] as const) {
    if (!Number.isFinite(slot[key]) || slot[key] < min || slot[key] > max) {
      throw new TypeError(`${field}.${key} is outside its allowed range`);
    }
  }
  const { audio, volume, pitch, loop, autoplay, refDistance, maxDistance, rollOffFactor } = slot;
  return { audio, volume, pitch, loop, autoplay, refDistance, maxDistance, rollOffFactor };
}

export class AudioListenerComponent extends Component<{ enabled: boolean }> {
  static readonly type = 'audio-listener';
  readonly type = AudioListenerComponent.type;

  constructor(enabled = true) {
    super({ enabled });
  }

  override toJSON(): ComponentData {
    return omitDefaults(this.allProperties(), { enabled: true });
  }

  static fromJSON(data: ComponentData): AudioListenerComponent {
    return new AudioListenerComponent(readEnabled(data));
  }
}
