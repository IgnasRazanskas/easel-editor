import type { AttributeSource } from '../../../shared/scripts';
import { ColliderComponent, RigidbodyComponent } from './components/physics';
import type { GameObject } from './game-object';

/** Whether an object has the component that an attribute with `@from` follows. */
export function hasSource(object: GameObject, source: AttributeSource): boolean {
  return object.hasComponent(
    source === 'rigidbody.mass' ? RigidbodyComponent.type : ColliderComponent.type,
  );
}
