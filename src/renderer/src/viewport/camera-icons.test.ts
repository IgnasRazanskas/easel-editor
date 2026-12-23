// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { CameraComponent } from '../core/components/camera';
import { LightComponent } from '../core/components/light';
import { ParticleSystemComponent } from '../core/components/particle-system';
import { AudioListenerComponent, SoundComponent } from '../core/components/sound';
import { GameObject } from '../core/game-object';
import {
  ComponentIcons,
  iconAt,
  iconRow,
  iconsIn,
  iconsOf,
  marksOf,
  type ScreenIcon,
} from './camera-icons';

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

  it('puts the icon that an object was given before those of its components', () => {
    const object = new GameObject('Start', { sceneIcon: { icon: 'flag', color: 'red' } });
    expect(marksOf(object, () => true)).toEqual([{ icon: 'flag', color: 'red', dx: 0, dy: 0 }]);
    object.addComponent(new LightComponent());
    expect(marksOf(object, () => true)).toEqual([
      { icon: 'flag', color: 'red', dx: -14, dy: 0 },
      { icon: 'light', dx: 14, dy: 0 },
    ]);
    expect(marksOf(object, (kind) => kind !== 'objectIcons')).toEqual([
      { icon: 'light', dx: 0, dy: 0 },
    ]);
  });

  it('shows the name of an object above it, as wide as it is, where it can be clicked', () => {
    const object = new GameObject('Start', { sceneIcon: { icon: 'label', color: 'blue' } });
    const [short] = marksOf(object, () => true);
    expect(short).toMatchObject({ label: 'Start', color: 'blue', dx: 0, dy: -15, height: 20 });
    object.setName('Spawn point of the blue team');
    const [label] = marksOf(object, () => true);
    expect(label!.width).toBeGreaterThan(short!.width!);
    object.setName('x'.repeat(500));
    expect(marksOf(object, () => true)[0]!.width).toBe(220);
    object.addComponent(new LightComponent());
    expect(marksOf(object, () => true).map(({ dy }) => dy)).toEqual([0, -28]);

    const { dx, dy, ...mark } = label!;
    const icons = [{ target: 'spawn', ...mark, x: 200 + dx, y: 200 + dy, depth: 1 }];
    expect(iconAt(icons, { x: 200 + label!.width! / 2 - 1, y: 185 })).toBe('spawn');
    expect(iconAt(icons, { x: 200, y: 200 })).toBeUndefined();
  });

  it('draws labels with the name as it is now', () => {
    const icons = new ComponentIcons<string>(document.body);
    const label = { target: 'a', icon: 'tag', color: 'red', x: 0, y: 0, depth: 1 } as const;
    icons.show([{ ...label, label: 'Old', width: 40, height: 20 }], () => false);
    icons.show([{ ...label, label: '<b>New</b>', width: 50, height: 20 }], () => true);
    const markers = document.querySelectorAll<HTMLElement>('.component-icon');
    expect([...markers].map((m) => m.textContent)).toEqual(['<b>New</b>']);
    expect(markers[0]!.className).toBe('component-icon label colored selected');
    expect(markers[0]!.style.width).toBe('50px');
    icons.dispose();
  });

  it('centres a row of icons on what they mark, without overlap', () => {
    expect(iconRow(1)).toEqual([0]);
    expect(iconRow(2)).toEqual([-14, 14]);
    expect(iconRow(3)).toEqual([-28, 0, 28]);
  });
});
