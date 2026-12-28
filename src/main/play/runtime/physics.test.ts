// @vitest-environment jsdom
import { Application, Entity, NullGraphicsDevice, Vec3 } from 'playcanvas';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { EaselComponent, EaselObject } from '../../projects/template/src/easel/types';
import type { PhysicsBody } from '../../projects/template/src/easel/physics.js';

interface Loader {
  addScene(app: Application, scene: object): Promise<Entity>;
  addPrefab(
    app: Application,
    prefab: object,
    options?: { parent: Entity; position: Vec3 },
  ): Promise<Entity>;
}
const [loader] = Object.values(
  import.meta.glob<Loader>('../../projects/template/src/easel/load-scene.js', { eager: true }),
);

let app: Application;
beforeEach(() => {
  const canvas = document.createElement('canvas');
  app = new Application(canvas, { graphicsDevice: new NullGraphicsDevice(canvas) });
});
afterEach(() => app.destroy());

function object(id: string, ...components: EaselComponent[]): EaselObject {
  return { id, name: id, parent: null, components };
}

function scene(...objects: EaselObject[]): Promise<Entity> {
  return loader!.addScene(app, { name: 'Test', objects, settings: { gravity: [0, 0, 0] } });
}

function physics(name: string): PhysicsBody {
  return (app.root.findByName(name) as Entity).physics!;
}

const tick = (steps = 1): void => {
  for (let i = 0; i < steps; i++) app.fire('update', 1 / 60);
};

it('simulates in world space, interpolates position and rotation and removes prefab bodies', async () => {
  const parent = new Entity('Parent', app);
  app.root.addChild(parent);
  parent.setPosition(5, 1, 0);
  parent.setLocalScale(2, 2, 2);
  const ball = object(
    'Ball',
    { type: 'collider', shape: 'sphere', density: 4 },
    {
      type: 'rigidbody',
      mass: 2,
      gravityScale: 0,
      ccd: true,
      lockPosition: [false, true, false],
      lockRotation: [false, true, true],
    },
  );
  const entity = await loader!.addPrefab(
    app,
    { objects: [ball] },
    { parent, position: new Vec3(1, 0, 0) },
  );
  const { body, collider } = entity.physics!;
  expect(body.translation().x).toBe(7);
  expect(body.mass()).toBeCloseTo(2);
  expect(collider!.radius()).toBe(1);
  expect(body.isCcdEnabled()).toBe(true);
  expect(body.gravityScale()).toBe(0);
  entity.physics!.applyImpulse({ x: 120, y: 120, z: 0 });
  body.applyTorqueImpulse({ x: 6, y: 6, z: 0 }, true);
  app.fire('update', 1.5 / 60);
  expect(body.translation().x).toBeCloseTo(8);
  expect(entity.physics!.velocity.x).toBeCloseTo(60);
  expect(entity.getPosition().x).toBeCloseTo(7.5);
  expect(entity.getPosition().y).toBeCloseTo(1);
  expect(entity.getRotation().x).toBeCloseTo(body.rotation().x / 2);
  expect(entity.getRotation().y).toBeCloseTo(0);
  parent.enabled = false;
  tick(2);
  expect(body.isEnabled()).toBe(false);
  parent.enabled = true;
  tick();
  expect(body.isEnabled()).toBe(true);
  entity.physics!.velocity = { x: 0, y: 3, z: 0 };
  expect(body.linvel()).toMatchObject({ x: 0, y: 3, z: 0 });
  body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  entity.physics!.applyImpulse({ x: 0, y: 0, z: 0.1 }, body.translation());
  expect(body.angvel().x).toBeCloseTo(0);
  const { x, y, z } = body.translation();
  entity.physics!.applyImpulse({ x: 0, y: 0, z: 0.1 }, { x, y: y + 1, z });
  expect(body.angvel().x).toBeGreaterThan(0.01);
  entity.destroy();
  expect(app.physics.world.bodies.len()).toBe(0);
  expect(app.physics.world.colliders.len()).toBe(0);
});

it('drops a dynamic box under scene gravity and stops it on the scaled floor', async () => {
  await loader!.addScene(app, {
    name: 'Drop',
    objects: [
      object('Ground', { type: 'transform', scale: [10, 1, 10] }, { type: 'collider' }),
      object(
        'Box',
        { type: 'transform', position: [0, 4, 0] },
        { type: 'collider' },
        { type: 'rigidbody' },
      ),
    ],
  });
  tick(120);
  expect(app.root.findByName('Box')!.getPosition().y).toBeCloseTo(1, 1);
});

it('creates every shape from the scaled object and all collider settings', async () => {
  const shapes = [
    'box',
    'sphere',
    'capsule',
    'cylinder',
    'cone',
    'convex-hull',
    'triangle-mesh',
  ] as const;
  const root = await scene(
    ...shapes.map((shape) =>
      object(
        shape,
        {
          type: 'collider',
          shape,
          offset: [1, 2, 3],
          friction: 0.7,
          bounciness: 0.3,
          groups: 2,
          mask: 4,
        },
        { type: 'mesh-renderer', mesh: 'builtin:cube', enabled: false },
        { type: 'transform', position: [1, 1, 1], rotation: [0, 0, 0], scale: [2, 3, 4] },
      ),
    ),
  );
  const types = app.physics.rapier.ShapeType;
  expect(shapes.map((name) => physics(name).collider?.shapeType())).toEqual([
    types.Cuboid,
    types.Ball,
    types.Capsule,
    types.Cylinder,
    types.Cone,
    types.ConvexPolyhedron,
    types.TriMesh,
  ]);
  const box = physics('box');
  expect(box.body.isFixed()).toBe(true);
  expect(box.collider!.translation()).toMatchObject({ x: 3, y: 7, z: 13 });
  expect(box.collider!.halfExtents()).toMatchObject({ x: 1, y: 1.5, z: 2 });
  expect(box.collider!.friction()).toBeCloseTo(0.7);
  expect(box.collider!.restitution()).toBeCloseTo(0.3);
  expect(box.collider!.collisionGroups()).toBe(0x20004);
  expect(physics('triangle-mesh').collider!.indices()).toHaveLength(36);
  expect(physics('capsule').collider!.halfHeight()).toBe(1);
  expect(physics('sphere').collider!.radius()).toBe(2);
  root.destroy();
  expect(app.physics.world.bodies.len()).toBe(0);
});

it('uses density, damping and script forces and ignores switched-off components', async () => {
  await scene(
    object(
      'Box',
      { type: 'rigidbody', linearDamping: 1, angularDamping: 2 },
      { type: 'collider', density: 3 },
    ),
    object('Fixed', { type: 'rigidbody', enabled: false }, { type: 'collider', mask: 0 }),
    object('Off', { type: 'collider', enabled: false }),
  );
  expect(physics('Fixed').body.isFixed()).toBe(true);
  expect(physics('Off')).toBeUndefined();
  const box = physics('Box');
  expect(box.body.mass()).toBe(3);
  expect(box.body.linearDamping()).toBe(1);
  expect(box.body.angularDamping()).toBe(2);
  box.applyForce({ x: 3, y: 0, z: 0 });
  tick(10);
  expect(box.body.linvel().x).toBeGreaterThan(0.1);
  expect(box.body.linvel().x).toBeLessThan(10 / 60);
});

it.each([true, false])(
  'delivers both ends of a contact to both objects (trigger %s)',
  async (trigger) => {
    await scene(
      object('Box', { type: 'collider', trigger }),
      object('Other', { type: 'rigidbody' }, { type: 'collider' }),
      object('Filtered', { type: 'collider', mask: 0 }),
    );
    const box = app.root.findByName('Box') as Entity;
    const other = app.root.findByName('Other') as Entity;
    const events: string[] = [];
    for (const entity of [box, other]) {
      for (const event of ['triggerstart', 'triggerend', 'collisionstart', 'collisionend']) {
        entity.on(event, (withEntity: Entity) => events.push(event + ' ' + withEntity.name));
      }
    }
    tick(2);
    const kind = trigger ? 'trigger' : 'collision';
    expect(events.sort()).toEqual([kind + 'start Box', kind + 'start Other']);
    if (trigger) expect(physics('Other').body.translation()).toMatchObject({ x: 0, y: 0, z: 0 });
    physics('Other').body.setTranslation({ x: 10, y: 0, z: 0 }, true);
    tick(2);
    expect(events.slice(2).sort()).toEqual([kind + 'end Box', kind + 'end Other']);
    expect(app.physics.raycast(new Vec3(10, 4, 0), Vec3.DOWN)?.entity).toBe(other);
    expect(app.physics.raycast(new Vec3(10, 4, 0), Vec3.DOWN, 10, other)).toBeNull();
  },
);

it('finishes both triggerstart callbacks before ending a contact destroyed by the first', async () => {
  const root = await scene(
    object('Area', { type: 'collider', trigger: true }),
    object('Player', { type: 'collider' }, { type: 'rigidbody' }),
  );
  const events: string[] = [];
  for (const entity of root.children) {
    entity.on('triggerstart', () => {
      events.push('start');
      if (events.length === 1) entity.destroy();
    });
    entity.on('triggerend', () => {
      if (entity.parent) events.push('end');
    });
  }
  tick(2);
  expect(events).toEqual(['start', 'start', 'end']);
  expect(app.physics.world.bodies.len()).toBe(1);
});

it('ends an overlap while the other entity is disabled and restarts it when enabled', async () => {
  await scene(
    object('Area', { type: 'collider', trigger: true }),
    object('Player', { type: 'collider' }, { type: 'rigidbody' }),
  );
  const area = app.root.findByName('Area')!;
  const player = app.root.findByName('Player')!;
  const events: string[] = [];
  area.on('triggerstart', () => events.push('start'));
  area.on('triggerend', () => events.push('end'));
  tick(2);
  player.enabled = false;
  tick(2);
  player.enabled = true;
  tick(2);
  expect(events).toEqual(['start', 'end', 'start']);
});

it.each([
  // Rapier reports both spherical and spring joints as generic. Check the actual constraints.
  ['fixed', 1, false, false],
  ['hinge', 1, false, true],
  ['slider', 4, false, false],
  ['ball', 1, true, true],
  ['spring', 2, true, true],
] as const)(
  'builds a %s joint between the bodies of each prefab copy',
  async (jointType, y, spinX, spinY) => {
    await scene(); // isolate joint constraints from gravity
    const parent = object(
      'Base',
      { type: 'collider' },
      { type: 'joint', jointType, connectedBody: 'Child', anchor: [0, 1, 0] },
    );
    const child = object(
      'Child',
      { type: 'rigidbody' },
      { type: 'collider' },
      { type: 'transform', position: [0, 4, 0] },
    );
    child.parent = parent.id;
    const prefab = { objects: [parent, child] };
    const a = await loader!.addPrefab(app, prefab);
    const b = await loader!.addPrefab(app, prefab, {
      parent: app.root,
      position: new Vec3(10, 0, 0),
    });
    for (const entity of [a, b])
      entity.physics!.joint!.body2().setAngvel({ x: 1, y: 1, z: 0 }, true);
    tick(180);
    for (const entity of [a, b]) {
      const joint = entity.physics!.joint!;
      expect(joint.body2().translation().y).toBeCloseTo(y, 1);
      expect(Math.abs(joint.body2().angvel().x) > 0.1).toBe(spinX);
      expect(Math.abs(joint.body2().angvel().y) > 0.1).toBe(spinY);
      expect(joint.contactsEnabled()).toBe(false);
      expect(joint.anchor1().y).toBe(1);
      expect(joint.body2()).toBe((entity.children[0] as Entity).physics!.body);
    }
    a.children[0]!.destroy();
    expect(a.physics!.joint).toBeNull();
    expect(b.physics!.joint).not.toBeNull();
    b.destroy();
    expect(app.physics.world.impulseJoints.len()).toBe(0);
  },
);

async function player(...obstacles: EaselObject[]): Promise<Entity> {
  const root = await loader!.addScene(app, {
    name: 'Course',
    objects: [
      object('Ground', { type: 'collider', size: [20, 1, 20], offset: [0, -0.5, 0] }),
      ...obstacles,
      object(
        'Player',
        { type: 'transform', position: [0, 1.1, 0] },
        { type: 'character-controller' },
      ),
    ],
  });
  tick(30);
  return root.findByName('Player') as Entity;
}

it('slides the player along a wall, ignores triggers, jumps and releases the controller', async () => {
  const entity = await player(
    object('Wall', { type: 'collider', size: [0.2, 6, 10], offset: [2, 2, 0] }),
    object('Area', { type: 'collider', trigger: true, offset: [0.5, 1, 0.5] }),
  );
  const { body, character } = entity.physics!;
  expect(body.isKinematic()).toBe(true);
  expect(character!.grounded).toBe(true);
  for (let i = 0; i < 60; i++) {
    character!.move({ x: 0.04, y: 0, z: 0.04 });
    tick();
  }
  expect(entity.getPosition().x).toBeCloseTo(1.39, 1);
  expect(entity.getPosition().z).toBeGreaterThan(2.2);
  character!.jump(5);
  tick(15);
  expect(character!.grounded).toBe(false);
  expect(entity.getPosition().y).toBeGreaterThan(1.7);
  tick(60);
  expect(character!.grounded).toBe(true);
  entity.destroy();
  expect(app.physics.world.characterControllers.size).toBe(0);
});

it('steps onto a low platform and climbs a shallow ramp', async () => {
  const entity = await player(
    object('Step', { type: 'collider', size: [2, 0.2, 4], offset: [2, 0.1, 0] }),
    object(
      'Ramp',
      { type: 'transform', position: [4, 0.42, 0], rotation: [0, 0, 18] },
      { type: 'collider', size: [2.4, 0.2, 4] },
    ),
  );
  const character = entity.physics!.character!;
  expect(character.controller.maxSlopeClimbAngle()).toBeCloseTo(Math.PI / 4);
  expect(character.controller.autostepMaxHeight()).toBeCloseTo(0.3);
  app.on('physics:step', () => character.move({ x: 0.03, y: 0, z: 0 }));
  tick(60);
  expect(entity.getPosition().y).toBeCloseTo(1.21, 1);
  tick(90);
  expect(entity.getPosition().x).toBeGreaterThan(3.8);
  expect(entity.getPosition().y).toBeGreaterThan(1.45);
});

it('follows a kinematic entity through a static sensor and ends the overlap on removal', async () => {
  await scene(
    object('Area', { type: 'collider', trigger: true }),
    object('Mover', { type: 'collider' }, { type: 'rigidbody', bodyType: 'kinematic' }),
  );
  const mover = app.root.findByName('Mover') as Entity;
  const enter = vi.fn();
  const leave = vi.fn();
  mover.on('triggerstart', enter);
  mover.on('triggerend', leave);
  tick(2);
  expect(enter).toHaveBeenCalledOnce();
  mover.setPosition(5, 0, 0);
  tick(2);
  expect(physics('Mover').body.translation().x).toBe(5);
  expect(leave).toHaveBeenCalledOnce();
  mover.setPosition(0, 0, 0);
  tick(2);
  (app.root.findByName('Area') as Entity).destroy();
  expect(leave).toHaveBeenCalledTimes(2);
});

it('lets code move a body itself in each frame, after physics placed everything', async () => {
  const log: string[] = [];
  // Like the prediction of a package: it says where the player is, and physics follows.
  app.on('physics:body', (entity: Entity, body: PhysicsBody) => {
    expect(entity.physics).toBe(body);
    log.push(`body ${entity.name}`);
    if (entity.name === 'Player') body.setRemote(true);
    if (entity.name === 'Broken') throw new Error('Not this one');
  });
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const box: EaselComponent = { type: 'collider', shape: 'box', size: [1, 1, 1] };
  await scene(
    object('Player', box, { type: 'character-controller' }),
    object(
      'Crate',
      { type: 'transform', position: [1.2, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      { type: 'rigidbody', bodyType: 'dynamic' },
      box,
    ),
    object('Broken', box, { type: 'transform', position: [0, 50, 0] } as never),
    object('Empty'),
  );
  expect(log.splice(0)).toEqual(['body Player', 'body Crate', 'body Broken']);
  expect(error).toHaveBeenCalledTimes(1);
  error.mockRestore();
  const player = app.root.findByName('Player') as Entity;
  const crate = app.root.findByName('Crate') as Entity;
  const frames: number[][] = [];
  app.on('physics:step', () => log.push('step'));
  app.on('physics:frame', (alpha: number, dt: number) => {
    log.push('frame');
    frames.push([alpha, dt]);
    player.translate(0.05, 0, 0);
  });
  app.fire('update', 2.5 / 60);
  app.fire('update', 0.25 / 60);
  expect(log).toEqual(['step', 'step', 'frame', 'frame']);
  expect(frames[0]![0]).toBeCloseTo(0.5);
  expect(frames[0]![1]).toBeCloseTo(2.5 / 60);
  expect(frames[1]![0]).toBeCloseTo(0.75);
  tick(18);
  // Physics did not take the player back or let it fall, and it pushed the crate.
  expect(player.getPosition().x).toBeCloseTo(1);
  expect(crate.getPosition().x).toBeGreaterThan(1.8);
  player.physics!.setRemote(false);
  expect(player.physics!.remote).toBe(false);
});

it.each([30, 60])('moves the same way with %i steps per second, and smoothly', async (tickRate) => {
  const { initPhysics } = await import('../../projects/template/src/easel/physics.js');
  const world = await initPhysics(app, tickRate);
  expect(world.tickRate).toBe(tickRate);
  const steps: number[] = [];
  app.on('physics:step', (dt: number) => steps.push(dt));
  const ball = { type: 'collider', shape: 'sphere' } as const;
  await loader!.addScene(app, {
    name: 'Test',
    settings: { gravity: [0, -10, 0] },
    objects: [
      object('Ball', ball, { type: 'rigidbody' }),
      object('Player', { type: 'character-controller' }, {
        ...{ type: 'transform', position: [5, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      } as never),
    ],
  });
  const [ball_, player] = ['Ball', 'Player'].map((name) => app.root.findByName(name) as Entity);
  const seen: number[] = [];
  for (let frame = 0; frame < 120; frame++) {
    player!.physics!.character!.move({ x: 2 / 120, y: 0, z: 0 });
    app.fire('update', 1 / 120);
    seen.push(player!.getPosition().x);
  }
  expect(steps).toHaveLength(tickRate);
  expect(steps[0]).toBe(1 / tickRate);
  // A step late, and the error of steps this long.
  expect(player!.getPosition().x).toBeCloseTo(5 + 2 - 2 / tickRate, 1);
  for (const entity of [ball_!, player!]) {
    expect(Math.abs(entity.getPosition().y + 5)).toBeLessThan(15 / tickRate);
  }
  // On a screen that is faster than physics, each frame goes on by the same way.
  const ways = seen.slice(20).map((x, i) => x - seen[i + 19]!);
  expect(Math.max(...ways)).toBeCloseTo(2 / 120);
  expect(Math.min(...ways)).toBeCloseTo(2 / 120);

  // A game that joins a server goes on with the steps of that, also after a stall.
  world.tickRate = 90 - tickRate;
  steps.length = 0;
  app.fire('update', 5);
  expect(steps.length).toBeGreaterThanOrEqual(world.tickRate === 60 ? 8 : 4);
  expect(steps.length).toBeLessThanOrEqual(world.tickRate === 60 ? 9 : 5);
  expect(steps[0]).toBe(1 / world.tickRate);
  expect(world.world.timestep).toBeCloseTo(1 / world.tickRate, 6);
});

it('keeps characters on the floor that they begin on, with 30 steps per second', async () => {
  const { initPhysics } = await import('../../projects/template/src/easel/physics.js');
  await initPhysics(app, 30);
  // From right on it to three centimetres above. A fall of one step is longer than their skin of one.
  const above = Array.from({ length: 60 }, (_, i) => i * 0.0005);
  const players = above.map((height, i) => {
    const position: [number, number, number] = [
      (i % 10) * 3 - 15,
      1 + height,
      Math.floor(i / 10) * 3,
    ];
    return object(`Player ${i}`, { type: 'transform', position }, { type: 'character-controller' });
  });
  const ground = { type: 'transform', position: [0, -0.5, 0], scale: [100, 1, 100] } as const;
  const objects = [object('Ground', ground as never, { type: 'collider' }), ...players];
  await loader!.addScene(app, { name: 'Stand', objects });
  for (let i = 0; i < 90; i++) app.fire('update', 1 / 30 + 1e-6);
  const heights = players.map(({ id }) => app.root.findByName(id)!.getPosition().y);
  // They stand on their skin.
  expect(Math.min(...heights)).toBeGreaterThan(1.005);
  expect(Math.max(...heights)).toBeLessThan(1.015);
  expect(players.every(({ id }) => physics(id).character!.grounded)).toBe(true);
});
