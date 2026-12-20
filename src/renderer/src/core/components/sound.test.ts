import { describe, expect, it } from 'vitest';
import { Editor } from '../editor';
import { AudioListenerComponent, DEFAULT_SOUND_SLOT, SoundComponent } from './sound';

describe('sound components', () => {
  it('round-trips the slots and a disabled listener through a scene', () => {
    const editor = new Editor();
    const object = editor.createEmpty();
    const data = {
      type: 'sound',
      positional: true,
      slots: { Ambient: { audio: 'audio/wind.ogg', loop: true }, Empty: {} },
    };
    editor.addComponent(object, SoundComponent.fromJSON(data));
    editor.addComponent(object, new AudioListenerComponent(false));

    editor.openScene(editor.serialize(), null);
    const loaded = editor.scene.findById(object.id);
    const sound = loaded?.getComponent(SoundComponent);
    expect(sound?.slots['Empty']).toEqual(DEFAULT_SOUND_SLOT);
    expect(sound?.toJSON()).toEqual(data);
    expect(loaded?.getComponent(AudioListenerComponent)?.enabled).toBe(false);
  });

  it('follows renamed audio assets in the open scene and keeps the slot names', () => {
    const editor = new Editor();
    const object = editor.createEmpty();
    const before = 'old/sound.wav';
    const after = 'new/sound.wav';
    const sound = SoundComponent.fromJSON({
      type: 'sound',
      slots: { [before]: { audio: before } },
    });
    editor.addComponent(object, sound);
    editor.followFiles(new Map([[before, after]]));
    expect(sound.slots[before]?.audio).toBe(after);
  });

  it.each([
    { ['__proto__']: {} },
    { ' ': {} },
    { Slot: null },
    { Slot: { audio: '' } },
    { Slot: { autoplay: 1 } },
    { Slot: { volume: 2 } },
    { Slot: { pitch: 0 } },
    { Slot: { refDistance: 4, maxDistance: 3 } },
  ])('rejects invalid slots %j', (slots) => {
    expect(() => SoundComponent.fromJSON({ type: 'sound', slots })).toThrow(TypeError);
  });
});
