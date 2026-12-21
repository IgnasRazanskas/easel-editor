import { icon, type IconName } from '../ui/icons';
import type { Rect } from './marquee';

/** Width and height of an icon in CSS pixels. It is the same however far away its object is. */
export const ICON_SIZE = 26;

/** Where an icon of something is in the scene view. */
export interface ScreenIcon<T> {
  target: T;
  /** What the icon shows. A target has at most one icon of each name. */
  icon: IconName;
  /** Centre of the icon, in CSS pixels from the top left of the view. */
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
  const half = ICON_SIZE / 2;
  return icons.filter(
    ({ x, y }) =>
      x + half >= rect.x &&
      x - half <= rect.x + rect.width &&
      y + half >= rect.y &&
      y - half <= rect.y + rect.height,
  );
}

/**
 * The component icons drawn over the scene view, so nothing in the scene can hide them. They let
 * the pointer through: the viewport picks them itself, together with the meshes.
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
    farthestFirst.forEach(({ target, icon: name, x, y }, order) => {
      const marker = this.markers.get(target)?.get(name) ?? this.createMarker(name);
      stale.delete(marker);
      let own = markers.get(target);
      if (!own) markers.set(target, (own = new Map()));
      own.set(name, marker);
      const half = ICON_SIZE / 2;
      marker.style.transform = `translate(${x - half}px, ${y - half}px)`;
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
    marker.style.width = marker.style.height = `${ICON_SIZE}px`;
    marker.appendChild(icon(name));
    this.element.appendChild(marker);
    return marker;
  }
}
