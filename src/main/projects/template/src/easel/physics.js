import RAPIER from '@dimforge/rapier3d-compat';
import { Quat, Vec3 } from 'playcanvas';
import { sceneSettings } from './lighting.js';
import {
  characterCollider,
  characterSettings,
  jointSettings,
  rigidbodySettings,
} from './physics-settings.js';
import { colliderDesc } from './physics-shapes.js';

/** Seconds that a frame can catch up, whatever the tick rate is. */
const MAX_LAG = 8 / 60;
/** A character that is deeper in the floor than this many skins stays there. */
const MAX_LIFT = 10;
let ready;

/**
 * Startup and the standalone scene/prefab loaders all share one world per application, with the tick
 * rate of whoever comes first. That is startup, which knows the game settings.
 */
export async function initPhysics(app, tickRate = 60) {
  if (app.physics) return app.physics;
  ready ??= RAPIER.init();
  await ready;
  return (app.physics ??= new Physics(app, tickRate));
}

function bodyDesc(entity, settings, shape) {
  const { x, y, z } = entity.getPosition();
  const {
    bodyType,
    mass,
    linearDamping,
    angularDamping,
    gravityScale,
    lockPosition,
    lockRotation,
    ccd,
  } = settings;
  const desc =
    bodyType === 'dynamic'
      ? RAPIER.RigidBodyDesc.dynamic()
      : bodyType === 'kinematic'
        ? RAPIER.RigidBodyDesc.kinematicPositionBased()
        : RAPIER.RigidBodyDesc.fixed();
  // Give explicit mass the inertia of the shape, without counting density a second time.
  if (!shape) desc.setAdditionalMass(mass || 1);
  else if (mass) shape.setMass(mass);
  return desc
    .setTranslation(x, y, z)
    .setRotation(entity.getRotation())
    .setLinearDamping(linearDamping)
    .setAngularDamping(angularDamping)
    .setGravityScale(gravityScale)
    .enabledTranslations(...lockPosition.map((locked) => !locked))
    .enabledRotations(...lockRotation.map((locked) => !locked))
    .setCcdEnabled(ccd);
}

function jointData(a, b, settings) {
  const { jointType, anchor, connectedAnchor, restLength, stiffness, damping } = settings;
  const first = new Vec3(...anchor).mul(a.getScale());
  const second = new Vec3(...connectedAnchor).mul(b.getScale());
  const direction = new Vec3(...settings.axis);
  const axis = direction.lengthSq() ? direction.normalize() : Vec3.UP;
  const joint = RAPIER.JointData;
  switch (jointType) {
    case 'fixed': {
      // Make the two frames agree at the current relative orientation.
      const relative = b.getRotation().clone().invert().mul(a.getRotation());
      return joint.fixed(first, Quat.IDENTITY, second, relative);
    }
    case 'hinge':
      return joint.revolute(first, second, axis);
    case 'slider':
      return joint.prismatic(first, second, axis);
    case 'ball':
      return joint.spherical(first, second);
    case 'spring':
      return joint.spring(restLength, stiffness, damping, first, second);
  }
}

class Character {
  grounded = false;
  verticalSpeed = 0;
  delta = new Vec3();
  up = new Vec3();
  motion = new Vec3();

  constructor(world, data) {
    const settings = characterSettings(data);
    this.world = world;
    this.skinWidth = settings.skinWidth;
    // Keep floor and wall contacts far enough apart for the next slide cast.
    this.nudge = Math.min(0.001, settings.skinWidth * 0.1);
    this.gravityScale = settings.gravityScale;
    const controller = world.createCharacterController(settings.skinWidth);
    controller.setNormalNudgeFactor(this.nudge);
    controller.setSlideEnabled(settings.slide);
    controller.setMaxSlopeClimbAngle((settings.maxSlope * Math.PI) / 180);
    controller.setMinSlopeSlideAngle((settings.slideSlope * Math.PI) / 180);
    if (settings.stepHeight > 0)
      controller.enableAutostep(settings.stepHeight, settings.stepWidth, false);
    if (settings.snapToGround > 0) controller.enableSnapToGround(settings.snapToGround);
    this.controller = controller;
  }

  move(delta) {
    this.delta.add(delta);
  }

  jump(speed) {
    if (!this.grounded) return;
    this.verticalSpeed = speed;
    this.grounded = false;
  }

  step({ body, collider, position }, gravity, dt) {
    const { controller, delta, up, motion } = this;
    const strength = up.copy(gravity).length();
    if (strength) up.mulScalar(-1 / strength);
    else up.copy(Vec3.UP);
    controller.setUp(up);
    this.verticalSpeed -= strength * this.gravityScale * dt;
    delta.addScaled(up, this.verticalSpeed * dt);
    // With steps of 1/60 of a second it hardly ever needs that, and moves as it always did.
    const raised = dt > 1 / 60 && delta.dot(up) < 0 ? this.lift(collider, up) : 0;
    const place = raised > 0 && collider.translation();
    if (place) collider.setTranslation(new Vec3().copy(place).addScaled(up, raised));
    controller.computeColliderMovement(
      collider,
      delta,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      collider.collisionGroups(),
    );
    controller.computedMovement(motion);
    if (place) {
      collider.setTranslation(place);
      motion.addScaled(up, raised);
    }
    this.grounded = controller.computedGrounded();
    if (
      (this.grounded && this.verticalSpeed < 0) ||
      (this.verticalSpeed > 0 && motion.dot(up) < delta.dot(up) - 0.0001)
    )
      this.verticalSpeed = 0;
    body.setNextKinematicTranslation(motion.add(position));
    delta.set(0, 0, 0);
  }

  /**
   * How far it has to go up before it moves, so that the floor stops it.
   *
   * It keeps a distance to everything, its skin. The casts of Rapier are wrong from a place that is closer to
   * the floor, and then it sinks and falls through. That happens to one that falls further in a step than its
   * skin is thick, which is each that stands somewhere with 30 steps per second.
   */
  lift(collider, up) {
    const { world, skinWidth, nudge } = this;
    const near = [];
    world.intersectionsWithShape(
      new Vec3().copy(collider.translation()).addScaled(up, -skinWidth),
      collider.rotation(),
      collider.shape,
      (other) => near.push(other) > 0,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      collider.collisionGroups(),
      collider,
    );
    // A capsule stands on its lower end. Unlike the whole of it, a ball is exact on a floor of a kilometre.
    const { shape } = collider;
    const isCapsule = shape.type === RAPIER.ShapeType.Capsule;
    const foot = isCapsule && new RAPIER.Ball(shape.radius);
    const axis = isCapsule && new Quat().copy(collider.rotation()).transformVector(Vec3.UP);
    const place = new Vec3().copy(collider.translation());
    if (isCapsule) place.addScaled(axis, axis.dot(up) > 0 ? -shape.halfHeight : shape.halfHeight);
    let raised = 0;
    for (const other of near) {
      const contact = isCapsule
        ? other.contactShape(foot, place, Quat.IDENTITY, skinWidth)
        : other.contactCollider(collider, skinWidth);
      // Away from the other. What is steeper is a wall.
      const slope = contact ? up.dot(contact.normal1) : 0;
      if (slope <= 0.5 || contact.distance >= skinWidth) continue;
      // To where one that stands still is.
      raised = Math.max(raised, (skinWidth + nudge - contact.distance) / slope);
    }
    return raised > skinWidth * MAX_LIFT ? 0 : raised;
  }
}

class PhysicsBody {
  contacts = new Map();
  position = new Vec3();
  rotation = new Quat();
  previousPosition = new Vec3();
  previousRotation = new Quat();
  renderPosition = new Vec3();
  renderRotation = new Quat();

  constructor(world, entity, rigidbody, collider, character) {
    const shape = collider && colliderDesc(entity, collider);
    if (collider && !shape)
      console.warn(`Cannot build collider for "${entity.name}". Check its scale and mesh.`);
    const settings = rigidbodySettings(rigidbody ?? { bodyType: 'static' });
    const playable = character && shape && !collider.trigger && collider.shape !== 'triangle-mesh';
    if (character && !playable)
      console.warn(`Character Controller on "${entity.name}" needs a solid convex collider.`);
    if (playable) settings.bodyType = 'kinematic';
    this.entity = entity;
    this.body = world.createRigidBody(bodyDesc(entity, settings, shape));
    this.collider = shape ? world.createCollider(shape, this.body) : null;
    this.character = playable ? new Character(world, character) : null;
    this.simulated = !!this.character || this.body.isDynamic();
    this.remote = false;
    this.readPose();
    this.savePose();
  }

  get joint() {
    // Rapier removes the joint automatically when either body leaves the world.
    return this.connection?.isValid() ? this.connection : null;
  }

  /** Metres per second. */
  get velocity() {
    const { x, y, z } = this.body.linvel();
    return new Vec3(x, y, z);
  }

  set velocity(velocity) {
    this.body.setLinvel(velocity, true);
  }

  applyForce(force) {
    this.body.addForce(force, true);
  }

  applyImpulse(impulse, point) {
    if (point) this.body.applyImpulseAtPoint(impulse, point, true);
    else this.body.applyImpulse(impulse, true);
  }

  /** Puts the body where its entity is now, at rest. */
  teleport() {
    const { entity, body, character } = this;
    body.setTranslation(entity.getPosition(), true);
    body.setRotation(entity.getRotation(), true);
    if (body.isDynamic()) {
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    }
    if (character) {
      character.verticalSpeed = 0;
      character.delta.set(0, 0, 0);
    }
    this.readPose();
    this.savePose();
  }

  /**
   * While it is remote, physics does not move the entity. The body follows it instead, for example
   * where another computer or the prediction of a package puts it, and still pushes the bodies that
   * are simulated here.
   */
  setRemote(remote) {
    if (this.remote === remote) return;
    this.remote = remote;
    if (remote) this.ownType = this.body.bodyType();
    this.body.setBodyType(
      remote ? RAPIER.RigidBodyType.KinematicPositionBased : this.ownType,
      true,
    );
    this.simulated = !remote && (!!this.character || this.body.isDynamic());
    this.teleport();
  }

  readPose() {
    this.body.translation(this.position);
    this.body.rotation(this.rotation);
  }

  savePose() {
    this.previousPosition.copy(this.position);
    this.previousRotation.copy(this.rotation);
  }

  beforeStep(gravity, dt) {
    const { entity, body } = this;
    if (body.isEnabled() !== entity.enabled) body.setEnabled(entity.enabled);
    if (!entity.enabled) return;
    if (this.simulated) this.savePose();
    if (body.isKinematic()) {
      if (this.character && !this.remote) this.character.step(this, gravity, dt);
      else body.setNextKinematicTranslation(entity.getPosition());
      body.setNextKinematicRotation(entity.getRotation());
    }
  }

  interpolate(alpha) {
    if (!this.simulated || !this.entity.enabled) return;
    this.renderPosition.lerp(this.previousPosition, this.position, alpha);
    if (this.character) return this.entity.setPosition(this.renderPosition);
    this.renderRotation.slerp(this.previousRotation, this.rotation, alpha);
    this.entity.setPositionAndRotation(this.renderPosition, this.renderRotation);
  }
}

class Physics {
  rapier = RAPIER;
  world = new RAPIER.World(new Vec3(...sceneSettings().gravity));
  elapsed = 0;
  events = new RAPIER.EventQueue(true);
  bodies = new Set();
  byCollider = new Map();
  notifications = [];

  constructor(app, tickRate) {
    this.app = app;
    this.tickRate = tickRate;
    app.on('update', this.update, this);
    app.once('destroy', () => {
      app.off('update', this.update, this);
      this.bodies.clear();
      this.byCollider.clear();
    });
    // AppBase fires destroy before script cleanup. Keep the world valid for those callbacks.
    app.root.once('destroy', () => {
      this.events.free();
      this.world.free();
      delete app.physics;
    });
  }

  /** Steps per second. The package Multiplayer sets it to that of the server while it is connected. */
  get tickRate() {
    return this.rate;
  }
  set tickRate(rate) {
    this.rate = rate;
    this.dt = 1 / rate;
    this.world.timestep = this.dt;
  }

  addEntities(objects, entities) {
    this.addBodies(objects, entities);
    this.addJoints(objects, entities);
  }

  addBodies(objects, entities) {
    for (const { id, components } of objects) {
      const rigidbody = components.find((c) => c.type === 'rigidbody' && c.enabled !== false);
      const character = components.find(
        (c) => c.type === 'character-controller' && c.enabled !== false,
      );
      const collider =
        components.find((c) => c.type === 'collider') ?? (character && characterCollider);
      const shape = collider?.enabled === false ? null : collider;
      if (!rigidbody && !shape) continue;
      const entity = entities.get(id);
      const entry = new PhysicsBody(this.world, entity, rigidbody, shape, character);
      this.bodies.add(entry);
      if (entry.collider) this.byCollider.set(entry.collider.handle, entry);
      entity.physics = entry;
      entry.remove = () => this.removeBody(entry);
      entity.once('destroy', entry.remove);
      // Also when the editor makes the body of a running game again.
      try {
        this.app.fire('physics:body', entity, entry);
      } catch (error) {
        console.error(`Could not prepare the body of "${entity.name}":`, error); // the scene goes on
      }
    }
  }

  removeBody(entry) {
    const { entity } = entry;
    entity.off('destroy', entry.remove);
    delete entity.physics;
    if (!this.bodies.delete(entry)) return; // the app is shutting down
    if (entry.collider) this.byCollider.delete(entry.collider.handle);
    for (const other of entry.contacts.keys()) this.contact(entry, other, false);
    if (entry.character) this.world.removeCharacterController(entry.character.controller);
    this.world.removeRigidBody(entry.body);
  }

  /** A joint may point forward in the file or at another object of this prefab copy. */
  addJoints(objects, entities) {
    for (const { id, components } of objects) {
      const data = components.find((c) => c.type === 'joint' && c.enabled !== false);
      if (!data) continue;
      const settings = jointSettings(data);
      if (!settings.connectedBody) continue;
      const a = entities.get(id);
      const b = entities.get(settings.connectedBody);
      if (!a.physics || !b?.physics || a === b) {
        console.warn(`Joint on "${a.name}" needs two different physics bodies.`);
        continue;
      }
      const joint = this.world.createImpulseJoint(
        jointData(a, b, settings),
        a.physics.body,
        b.physics.body,
        true,
      );
      joint.setContactsEnabled(settings.collide);
      a.physics.connection = joint;
    }
  }

  contact(a, b, started) {
    if (!a || !b || a.contacts.has(b) === started) return;
    let kind = a.contacts.get(b);
    if (started) {
      kind = a.collider.isSensor() || b.collider.isSensor() ? 'trigger' : 'collision';
      a.contacts.set(b, kind);
      b.contacts.set(a, kind);
    } else {
      a.contacts.delete(b);
      b.contacts.delete(a);
    }

    // A listener can destroy a body. Deliver the resulting end after both start callbacks.
    const pending = this.notifications;
    pending.push({ first: a.entity, second: b.entity, event: kind + (started ? 'start' : 'end') });
    if (pending.length > 1) return;
    try {
      for (const { first, second, event } of pending) {
        if (first.physics) first.fire(event, second);
        if (second.physics) second.fire(event, first);
      }
    } finally {
      pending.length = 0;
    }
  }

  step() {
    const { dt } = this;
    this.app.fire('physics:step', dt);
    for (const entry of this.bodies) entry.beforeStep(this.world.gravity, dt);
    this.world.step(this.events);
    for (const entry of this.bodies) {
      if (entry.simulated && entry.entity.enabled) entry.readPose();
    }
    // Run user callbacks outside the WASM queue drain. They can destroy either entity.
    const changes = [];
    this.events.drainCollisionEvents((a, b, started) => changes.push([a, b, started]));
    for (const [a, b, started] of changes) {
      this.contact(this.byCollider.get(a), this.byCollider.get(b), started);
    }
  }

  update(dt) {
    // Drop excess time on a long stall instead of chasing an ever-growing backlog.
    this.elapsed += Math.min(dt, MAX_LAG);
    while (this.elapsed >= this.dt) {
      this.elapsed -= this.dt; // first, as what a step does can change the rate
      this.step();
    }
    const alpha = this.elapsed / this.dt;
    for (const entry of this.bodies) entry.interpolate(alpha);
    // Everything is in place now. `alpha` is how far this frame is from the last step to the next.
    this.app.fire('physics:frame', alpha, dt);
  }

  raycast(origin, direction, distance = Infinity, exclude) {
    const dir = new Vec3().copy(direction);
    if (!dir.lengthSq() || distance < 0) return null;
    const ray = new RAPIER.Ray(origin, dir.normalize());
    const hit = this.world.castRayAndGetNormal(
      ray,
      distance,
      true,
      undefined,
      undefined,
      exclude?.physics?.collider ?? undefined,
    );
    if (!hit) return null;
    return {
      collider: hit.collider,
      entity: this.byCollider.get(hit.collider.handle)?.entity ?? null,
      distance: hit.timeOfImpact,
      point: new Vec3().copy(ray.pointAt(hit.timeOfImpact)),
      normal: new Vec3().copy(hit.normal),
    };
  }
}
