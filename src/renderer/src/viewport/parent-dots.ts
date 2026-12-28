import type { GameObject } from '../core/game-object';
import type { SceneSync } from './scene-sync';
import type { ViewProjection } from './view-projection';

/**
 * The parents of the selected objects, each once. Those inside another selected object are left
 * out, as they have no gizmo of their own.
 */
export function parentsOf(selection: readonly GameObject[]): Set<GameObject> {
  const selected = new Set(selection);
  const parents = new Set<GameObject>();
  for (const { parent } of selection) {
    let above = parent;
    while (above && !selected.has(above)) above = above.parent;
    if (parent && !above) parents.add(parent);
  }
  return parents;
}

/** White dots over the scene view, where the parents of the selected objects have their pivots. */
export class ParentDots {
  private readonly layer = document.createElement('div');

  constructor(
    container: HTMLElement,
    private readonly sync: SceneSync,
    private readonly view: ViewProjection,
  ) {
    this.layer.className = 'parent-dots';
    container.appendChild(this.layer);
  }

  /**
   * Places the dots where the parents are seen now. Call before each frame is drawn.
   * @param opacity How visible the dots are, from 0 to 1.
   */
  show(parents: Iterable<GameObject>, opacity: number): void {
    this.layer.style.opacity = String(opacity);
    let count = 0;
    for (const parent of parents) {
      const position = this.sync.entityFor(parent)?.getPosition();
      if (!position) continue;
      const { x, y, depth } = this.view.project([position.x, position.y, position.z]);
      if (depth <= this.view.near) continue;
      const dot = this.layer.children[count++] ?? this.addDot();
      (dot as HTMLElement).style.transform = `translate(${x}px, ${y}px)`;
    }
    while (this.layer.children.length > count) this.layer.lastElementChild?.remove();
  }

  dispose(): void {
    this.layer.remove();
  }

  private addDot(): HTMLElement {
    const dot = document.createElement('div');
    dot.className = 'parent-dot';
    this.layer.appendChild(dot);
    return dot;
  }
}
