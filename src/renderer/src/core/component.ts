import type { GameObject } from './game-object';

/** Plain JSON a component serializes to. `type` selects the component definition. */
export interface ComponentData {
  type: string;
  [key: string]: unknown;
}

/**
 * Base class for everything attached to a GameObject.
 * Subclasses call `changed()` after mutating state so the scene can notify listeners.
 */
export abstract class Component {
  abstract readonly type: string;
  private owner: GameObject | null = null;

  get gameObject(): GameObject | null {
    return this.owner;
  }

  /** @internal Called by GameObject when the component is attached or detached. */
  setOwner(owner: GameObject | null): void {
    this.owner = owner;
  }

  /**
   * Reports a change to the scene.
   * @param source Who made the change, so that the originator can ignore its own echo.
   */
  protected changed(source?: unknown): void {
    this.owner?.notifyComponentChanged(this, source);
  }

  abstract toJSON(): ComponentData;
}
