import type { Component } from '../core/component';
import { CameraComponent } from '../core/components/camera';
import { LightComponent } from '../core/components/light';
import { ParticleSystemComponent } from '../core/components/particle-system';
import { AudioListenerComponent, SoundComponent } from '../core/components/sound';
import type { GameObject } from '../core/game-object';
import { LOOK_COLORS, type LookColor } from '../../../shared/object-looks';
import { h } from '../ui/dom';
import { icon, sceneIconName, type IconName } from '../ui/icons';
import type { Rect } from './marquee';
import type { IconKind } from './view-options';

/** Width and height of an icon in CSS pixels. It is the same however far away its object is. */
export const ICON_SIZE = 26;
/** Space between the icons of one object, which stand in a row. */
const ICON_GAP = 2;

/** Of the labels that show the name of an object. The styles of `.component-icon.label` fit these. */
const LABEL_HEIGHT = 20;
/** How far the tip below a label reaches. */
const LABEL_TIP = 5;
const LABEL_PADDING = 14;
/** Longer names are cut off. */
const MAX_LABEL_WIDTH = 220;
const LABEL_FONT = "600 12px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

/** The components that give their object an icon, in the order the icons stand in a row. */
const COMPONENT_ICONS: readonly {
  kind: IconKind;
  icon: IconName;
  component: abstract new (...args: never[]) => Component;
}[] = [
  { kind: 'cameraIcons', icon: 'camera', component: CameraComponent },
  { kind: 'lightIcons', icon: 'light', component: LightComponent },
  { kind: 'particleIcons', icon: 'particles', component: ParticleSystemComponent },
  { kind: 'soundIcons', icon: 'sound', component: SoundComponent },
  { kind: 'audioListenerIcons', icon: 'audioListener', component: AudioListenerComponent },
];

export const ICON_KINDS: readonly IconKind[] = [
  'objectIcons',
  ...COMPONENT_ICONS.map(({ kind }) => kind),
];

/**
 * The icons of an object's components: one for each that is switched on and whose kind of icon is
 * shown. It does not look at whether the object itself is enabled or hidden.
 */
export function iconsOf(object: GameObject, shows: (kind: IconKind) => boolean): IconName[] {
  return COMPONENT_ICONS.filter(
    ({ kind, component }) => shows(kind) && object.getComponent(component)?.enabled,
  ).map(({ icon: name }) => name);
}

/** How far right of the point they mark the centres of a row of `count` icons are. */
export function iconRow(count: number): number[] {
  const step = ICON_SIZE + ICON_GAP;
  return Array.from({ length: count }, (_, i) => (i - (count - 1) / 2) * step);
}

/** An icon or label of an object, and where it is around the point that it marks. */
export interface IconMark {
  /** What it shows. An object has at most one mark of each name. */
  icon: IconName;
  /** Shown instead of the icon. */
  label?: string;
  /** Preset color behind it. Icons of components have none. */
  color?: LookColor;
  /** Of the centre, in CSS pixels. */
  dx: number;
  dy: number;
  /** In CSS pixels. Left out for those of {@link ICON_SIZE}. */
  width?: number;
  height?: number;
}

/**
 * Everything that marks an object: the icon that it was given and those of its components in a row,
 * and its label above them, with a tip that ends where the object is or at the row.
 */
export function marksOf(object: GameObject, shows: (kind: IconKind) => boolean): IconMark[] {
  const own = shows('objectIcons') ? object.sceneIcon : null;
  const row: Pick<IconMark, 'icon' | 'color'>[] = iconsOf(object, shows).map((name) => ({
    icon: name,
  }));
  if (own && own.icon !== 'label') row.unshift({ icon: sceneIconName(own.icon), color: own.color });
  const offsets = iconRow(row.length);
  const marks: IconMark[] = row.map((mark, i) => ({ ...mark, dx: offsets[i]!, dy: 0 }));
  if (own?.icon === 'label') {
    const above = row.length > 0 ? ICON_SIZE / 2 : 0;
    marks.push({
      icon: sceneIconName('label'),
      label: object.name,
      color: own.color,
      dx: 0,
      dy: -(above + LABEL_TIP + LABEL_HEIGHT / 2),
      width: labelWidth(object.name),
      height: LABEL_HEIGHT,
    });
  }
  return marks;
}

let measuring: CanvasRenderingContext2D | null | undefined;
const labelWidths = new Map<string, number>();

/** How wide the label of a name is, so that clicks and box select know without its element. */
function labelWidth(name: string): number {
  const known = labelWidths.get(name);
  if (known !== undefined) return known;
  measuring ??= document.createElement('canvas').getContext('2d');
  if (measuring) measuring.font = LABEL_FONT;
  const text = measuring?.measureText(name).width ?? name.length * 7;
  const width = Math.min(MAX_LABEL_WIDTH, Math.max(LABEL_HEIGHT, Math.ceil(text) + LABEL_PADDING));
  if (labelWidths.size > 2000) labelWidths.clear(); // names that were typed or are gone
  labelWidths.set(name, width);
  return width;
}

/** Where an icon or label of something is in the scene view. */
export interface ScreenIcon<T> extends Omit<IconMark, 'dx' | 'dy'> {
  target: T;
  /** Its centre, in CSS pixels from the top left of the view. */
  x: number;
  y: number;
  /** Distance in front of the viewing camera. Nearer icons are drawn over farther ones. */
  depth: number;
}

/** What the topmost icon under a point stands for. */
export function iconAt<T>(
  icons: readonly ScreenIcon<T>[],
  point: { x: number; y: number },
): T | undefined {
  const size = { x: point.x, y: point.y, width: 0, height: 0 };
  return iconsIn(icons, size).sort((a, b) => a.depth - b.depth)[0]?.target;
}

/** The icons that a rectangle touches. */
export function iconsIn<T>(icons: readonly ScreenIcon<T>[], rect: Rect): ScreenIcon<T>[] {
  return icons.filter(
    ({ x, y, width = ICON_SIZE, height = ICON_SIZE }) =>
      x + width / 2 >= rect.x &&
      x - width / 2 <= rect.x + rect.width &&
      y + height / 2 >= rect.y &&
      y - height / 2 <= rect.y + rect.height,
  );
}

/**
 * The icons and labels of objects drawn over the scene view, so nothing in the scene can hide them.
 * They let the pointer through: the viewport picks them itself, together with the meshes.
 */
export class ComponentIcons<T> {
  private readonly element = document.createElement('div');
  private markers = new Map<T, Map<IconName, HTMLElement>>();

  constructor(container: HTMLElement) {
    this.element.className = 'component-icons';
    container.appendChild(this.element);
  }

  /** Shows an icon at each of these places, and no others. */
  show(icons: readonly ScreenIcon<T>[], isSelected: (target: T) => boolean): void {
    const stale = new Set(this.element.children);
    const markers = new Map<T, Map<IconName, HTMLElement>>();
    const farthestFirst = [...icons].sort((a, b) => b.depth - a.depth);
    farthestFirst.forEach((mark, order) => {
      const { target, icon: name, x, y, width = ICON_SIZE, height = ICON_SIZE } = mark;
      const marker = this.markers.get(target)?.get(name) ?? this.createMarker(name);
      stale.delete(marker);
      let own = markers.get(target);
      if (!own) markers.set(target, (own = new Map<IconName, HTMLElement>()));
      own.set(name, marker);
      if (mark.label !== undefined && marker.textContent !== mark.label) {
        marker.replaceChildren(h('span', { text: mark.label }));
      }
      marker.classList.toggle('label', mark.label !== undefined);
      marker.classList.toggle('colored', mark.color !== undefined);
      if (mark.color) marker.style.setProperty('--look', LOOK_COLORS[mark.color]);
      marker.style.width = `${width}px`;
      marker.style.height = `${height}px`;
      marker.style.transform = `translate(${x - width / 2}px, ${y - height / 2}px)`;
      marker.style.zIndex = String(order);
      marker.classList.toggle('selected', isSelected(target));
    });
    for (const marker of stale) marker.remove();
    this.markers = markers;
  }

  dispose(): void {
    this.element.remove();
    this.markers.clear();
  }

  private createMarker(name: IconName): HTMLElement {
    const marker = document.createElement('div');
    marker.className = 'component-icon';
    marker.dataset['icon'] = name;
    marker.appendChild(icon(name));
    this.element.appendChild(marker);
    return marker;
  }
}
