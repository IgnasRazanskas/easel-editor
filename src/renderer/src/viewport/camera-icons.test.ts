import { describe, expect, it } from 'vitest';
import { CameraComponent } from '../core/components/camera';
import { LightComponent } from '../core/components/light';
import { ParticleSystemComponent } from '../core/components/particle-system';
import { AudioListenerComponent, SoundComponent } from '../core/components/sound';
import { GameObject } from '../core/game-object';
import { iconAt, iconRow, iconsIn, iconsOf, type ScreenIcon } from './camera-icons';

const icons: ScreenIcon<string>[] = [
  { target: 'far', icon: 'camera', x: 100, y: 100, depth: 20 },
  { target: 'near', icon: 'camera', x: 110, y: 100, depth: 5 },
  { target: 'apart', icon: 'camera', x: 300, y: 200, depth: 1 },
];

describe('component icons', () => {
  it('picks the icon under a point', () => {
    expect(iconAt(icons, { x: 89, y: 91 })).toBe('far');
    expect(iconAt(icons, { x: 300, y: 212 })).toBe('apart');
    expect(iconAt(icons, { x: 200, y: 100 })).toBeUndefined();
  });

  it('picks the nearest of overlapping icons', () => {
    expect(iconAt(icons, { x: 105, y: 100 })).toBe('near');
  });

  it('finds every icon a rectangle touches', () => {
    const found = iconsIn(icons, { x: 0, y: 0, width: 98, height: 90 });
    expect(found.map((i) => i.target)).toEqual(['far', 'near']);
  });

  it('gives an object an icon for each of its components that has one', () => {
    const object = new GameObject();
    expect(iconsOf(object, () => true)).toEqual([]);
    object.addComponent(new AudioListenerComponent());
    object.addComponent(new SoundComponent());
    object.addComponent(new ParticleSystemComponent());
    object.addComponent(new LightComponent());
    object.addComponent(new CameraComponent());
    expect(iconsOf(object, () => true)).toEqual([
      'camera',
      'light',
      'particles',
      'sound',
      'audioListener',
    ]);
  });

  it('leaves out the icons of switched off components and of kinds that are not shown', () => {
    const object = new GameObject();
    object.addComponent(new LightComponent({ enabled: false }));
    object.addComponent(new SoundComponent());
    object.addComponent(new ParticleSystemComponent());
    expect(iconsOf(object, (kind) => kind !== 'soundIcons')).toEqual(['particles']);
  });

  it('centres a row of icons on what they mark, without overlap', () => {
    expect(iconRow(1)).toEqual([0]);
    expect(iconRow(2)).toEqual([-14, 14]);
    expect(iconRow(3)).toEqual([-28, 0, 28]);
  });
});
