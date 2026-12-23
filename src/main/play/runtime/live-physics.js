import { componentOf, same } from './live-components.js';

/** The components that make up a body. */
const BODY_COMPONENTS = ['rigidbody', 'collider', 'character-controller'];
/** Colliders made from the mesh of the object. */
const MESH_SHAPES = ['convex-hull', 'triangle-mesh'];

/**
 * Brings changes in the editor to the physics world, after the entities have changed. A body that
 * is not about them keeps its speed and place.
 * @param {{ app: import('playcanvas').AppBase, scene: object, entities: Map<string, import('playcanvas').Entity> }} context
 * @param {import('./live.js').Edit[]} edits
 */
export function updatePhysics({ app, scene, entities }, edits) {
  const { physics } = app;
  const objects = new Map(scene.objects.map((object) => [object.id, object]));
  const moved = new Set();
  const rebuilt = new Set();
  const newJoints = new Set();
  for (const { before, after, entity } of edits) {
    const isChanged = (type) => !same(componentOf(before, type), componentOf(after, type));
    const usesMesh = MESH_SHAPES.includes(componentOf(after, 'collider')?.shape);
    if (BODY_COMPONENTS.some(isChanged) || (usesMesh && isChanged('mesh-renderer'))) {
      rebuilt.add(after);
    }
    if (isChanged('joint')) newJoints.add(after);
    const isReparented = before.parent !== after.parent;
    if (!isReparented && !isChanged('transform')) continue;
    // Colliders are made for the scale that the object has in the world.
    const scale = (object) => componentOf(object, 'transform')?.scale ?? [1, 1, 1];
    const isScaled = isReparented || !same(scale(before), scale(after));
    entity.forEach((node) => {
      moved.add(node);
      if (isScaled && objects.has(node.guid)) rebuilt.add(objects.get(node.guid));
    });
  }

  // The game can have turned, moved or scaled a body since, so all of its transform goes back to the
  // scene, not only what was edited. All are in place before any body reads its place in the world.
  const bodies = [...moved].filter((node) => node.physics);
  for (const node of bodies) resetTransform(node, objects.get(node.guid));
  for (const { physics: body } of bodies) teleport(body);
  rebuild(app, [...rebuilt], entities);

  for (const { id } of rebuilt) moved.add(entities.get(id));
  const joined = scene.objects.filter((object) => {
    const entity = entities.get(object.id);
    if (!entity) return false;
    if (newJoints.has(object)) return true;
    const data = componentOf(object, 'joint');
    const other = entities.get(data?.connectedBody);
    if (!data || data.enabled === false || !entity.physics || !other?.physics) return false;
    return moved.has(entity) || moved.has(other);
  });
  for (const { id } of joined) {
    const body = entities.get(id).physics;
    if (body?.joint) physics.world.removeImpulseJoint(body.joint, true);
    if (body) body.connection = undefined;
  }
  physics.addJoints(joined, entities);
}

/** A sleeping body does not notice that something else moved. */
export function wakeBodies(physics) {
  for (const { body } of physics.bodies) if (body.isDynamic()) body.wakeUp();
}

/** Gives an entity the transform of its object again. Those that the game added have no object. */
function resetTransform(entity, object) {
  if (!object) return;
  const {
    position = [0, 0, 0],
    rotation = [0, 0, 0],
    scale = [1, 1, 1],
  } = componentOf(object, 'transform') ?? {};
  entity.setLocalPosition(...position);
  entity.setLocalEulerAngles(...rotation);
  entity.setLocalScale(...scale);
}

/** Puts a body where its entity is now, at rest. */
function teleport(entry) {
  const { entity, body, character } = entry;
  body.setTranslation(entity.getPosition(), true);
  body.setRotation(entity.getRotation(), true);
  if (body.isDynamic()) {
    body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }
  if (character) character.verticalSpeed = 0;
  entry.readPose();
  entry.savePose();
}

/** Makes bodies again from their objects, with the speed that they had. */
function rebuild(app, objects, entities) {
  const { physics } = app;
  const speeds = new Map();
  for (const { id } of objects) {
    const entry = entities.get(id)?.physics;
    if (!entry) continue;
    const { body, character } = entry;
    speeds.set(id, {
      linear: body.linvel(),
      angular: body.angvel(),
      vertical: character?.verticalSpeed,
    });
    // The entity stays, so it hears that its contacts ended too. They start again if they last.
    for (const other of [...entry.contacts.keys()]) physics.contact(entry, other, false);
    if (entities.get(id).physics) physics.removeBody(entry);
  }
  // Something can have been destroyed by a script that heard about a contact.
  const existing = objects.filter(({ id }) => app.getEntityFromIndex(id));
  physics.addBodies(existing, entities);
  for (const { id } of existing) {
    const entry = entities.get(id).physics;
    const speed = speeds.get(id);
    if (!entry || !speed) continue;
    if (entry.body.isDynamic()) {
      entry.body.setLinvel(speed.linear, true);
      entry.body.setAngvel(speed.angular, true);
    }
    if (entry.character) entry.character.verticalSpeed = speed.vertical ?? 0;
  }
}
