import type { GameObject } from './game-object';

/** The object with the Screen that an object is in, which can be itself. Of nested ones, the nearest. */
export function screenOf(object: GameObject): GameObject | null {
  let node: GameObject | null = object;
  while (node && !node.hasComponent('screen')) node = node.parent;
  return node;
}

/** Whether an object has a Screen that covers the window in the game. */
export function isOverlayScreen(object: GameObject): boolean {
  return object.getComponentByType('screen')?.getProperty('space') === 'overlay';
}

/** Whether an object is part of UI that covers the window in the game. */
export function isInOverlay(object: GameObject): boolean {
  const screen = screenOf(object);
  return screen !== null && isOverlayScreen(screen);
}
