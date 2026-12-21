import RAPIER from '@dimforge/rapier3d-compat';
import { Quat, Vec3 } from 'playcanvas';
import { sceneSettings } from './lighting.js';
import { jointSettings, rigidbodySettings } from './physics-settings.js';
import { colliderDesc } from './physics-shapes.js';

const STEP = 1 / 60;
const MAX_STEPS = 8;
let ready;

/** Startup and the standalone scene/prefab loaders all share one world per application. */
export async function initPhysics(app) {
  if (app.physics) return app.physics;
  ready ??= RAPIER.init();
  await ready;
  return (app.physics ??= new Physics(app));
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

class PhysicsBody {
  contacts = new Map();
  position = new Vec3();
  rotation = new Quat();
  previousPosition = new Vec3();
  previousRotation = new Quat();
  renderPosition = new Vec3();
  renderRotation = new Quat();

  constructor(world, entity, rigidbody, collider) {
    const shape = collider && colliderDesc(entity, collider);
    if (collider && !shape)
      console.warn(`Cannot build collider for "${entity.name}". Check its scale and mesh.`);
    const settings = rigidbodySettings(rigidbody ?? { bodyType: 'static' });
    this.entity = entity;
    this.body = world.createRigidBody(bodyDesc(entity, settings, shape));
    this.collider = shape ? world.createCollider(shape, this.body) : null;
    this.readPose();
    this.savePose();
  }

  get joint() {
    // Rapier removes the joint automatically when either body leaves the world.
    return this.connection?.isValid() ? this.connection : null;
  }

  applyForce(force) {
    this.body.addForce(force, true);
  }

  applyImpulse(impulse) {
    this.body.applyImpulse(impulse, true);
  }

  readPose() {
    this.body.translation(this.position);
    this.body.rotation(this.rotation);
  }

  savePose() {
    this.previousPosition.copy(this.position);
    this.previousRotation.copy(this.rotation);
  }

  beforeStep() {
    const { entity, body } = this;
    if (body.isEnabled() !== entity.enabled) body.setEnabled(entity.enabled);
    if (!entity.enabled) return;
    if (body.isKinematic()) {
      body.setNextKinematicTranslation(entity.getPosition());
      body.setNextKinematicRotation(entity.getRotation());
    } else if (body.isDynamic()) this.savePose();
  }

  interpolate(alpha) {
    if (!this.entity.enabled || !this.body.isDynamic()) return;
    this.renderPosition.lerp(this.previousPosition, this.position, alpha);
    this.renderRotation.slerp(this.previousRotation, this.rotation, alpha);
    this.entity.setPositionAndRotation(this.renderPosition, this.renderRotation);
  }
}

function contact(a, b, started) {
  if (!a || !b || a.contacts.has(b) === started) return;
  const kind = started
    ? a.collider.isSensor() || b.collider.isSensor()
      ? 'trigger'
      : 'collision'
    : a.contacts.get(b);
  if (started) {
    a.contacts.set(b, kind);
    b.contacts.set(a, kind);
  } else {
    a.contacts.delete(b);
    b.contacts.delete(a);
  }
  const event = kind + (started ? 'start' : 'end');
  a.entity.fire(event, b.entity);
  b.entity.fire(event, a.entity);
}

class Physics {
  rapier = RAPIER;
  world = new RAPIER.World(new Vec3(...sceneSettings().gravity));
  elapsed = 0;
  events = new RAPIER.EventQueue(true);
  bodies = new Set();
  byCollider = new Map();

  constructor(app) {
    this.app = app;
    this.world.timestep = STEP;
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

  addEntities(objects, entities) {
    for (const { id, components } of objects) {
      const rigidbody = components.find((c) => c.type === 'rigidbody' && c.enabled !== false);
      const collider = components.find((c) => c.type === 'collider' && c.enabled !== false);
      if (!rigidbody && !collider) continue;
      const entity = entities.get(id);
      const entry = new PhysicsBody(this.world, entity, rigidbody, collider);
      this.bodies.add(entry);
      if (entry.collider) this.byCollider.set(entry.collider.handle, entry);
      entity.physics = entry;
      entity.once('destroy', () => {
        delete entity.physics;
        if (!this.bodies.delete(entry)) return; // the app is shutting down
        if (entry.collider) this.byCollider.delete(entry.collider.handle);
        for (const other of entry.contacts.keys()) contact(entry, other, false);
        this.world.removeRigidBody(entry.body);
      });
    }

    // A joint may point forward in the file or at another object of this prefab copy.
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

  step() {
    this.app.fire('physics:step', STEP);
    for (const entry of this.bodies) entry.beforeStep();
    this.world.step(this.events);
    for (const entry of this.bodies) {
      if (entry.entity.enabled && entry.body.isDynamic()) entry.readPose();
    }
    // Run user callbacks outside the WASM queue drain. They can destroy either entity.
    const changes = [];
    this.events.drainCollisionEvents((a, b, started) => changes.push([a, b, started]));
    for (const [a, b, started] of changes) {
      contact(this.byCollider.get(a), this.byCollider.get(b), started);
    }
  }

  update(dt) {
    // Drop excess time on a long stall instead of chasing an ever-growing backlog.
    this.elapsed += Math.min(dt, STEP * MAX_STEPS);
    while (this.elapsed >= STEP) {
      this.step();
      this.elapsed -= STEP;
    }
    for (const entry of this.bodies) entry.interpolate(this.elapsed / STEP);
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
