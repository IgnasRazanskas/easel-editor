// The editor and the game read the same defaults and reject the same invalid dimensions.
const triple = (value, test) => Array.isArray(value) && value.length === 3 && value.every(test);
const positive = (n) => Number.isFinite(n) && n >= 0.001;
const nonnegative = (n) => Number.isFinite(n) && n >= 0;
const bits = (n) => Number.isInteger(n) && n >= 0 && n <= 65535;
const boolean = (v) => typeof v === 'boolean';

function read(type, data, fields) {
  const values = {};
  for (const [key, [fallback, valid]] of Object.entries(fields)) {
    const value = data[key] === undefined ? fallback : data[key];
    if (!valid(value)) throw new TypeError(`Invalid ${type}.${key}`);
    values[key] = value;
  }
  return values;
}

export function colliderSettings(data = {}) {
  const shapes = ['box', 'sphere', 'capsule', 'cylinder', 'cone', 'convex-hull', 'triangle-mesh'];
  return read('collider', data, {
    shape: ['box', (v) => shapes.includes(v)],
    size: [[1, 1, 1], (v) => triple(v, positive)],
    radius: [0.5, positive],
    height: [2, positive],
    offset: [[0, 0, 0], (v) => triple(v, Number.isFinite)],
    friction: [0.5, nonnegative],
    bounciness: [0, (v) => nonnegative(v) && v <= 1],
    density: [1, nonnegative],
    groups: [1, bits],
    mask: [65535, bits],
    trigger: [false, boolean],
  });
}

export function rigidbodySettings(data = {}) {
  return read('rigidbody', data, {
    bodyType: ['dynamic', (v) => ['static', 'dynamic', 'kinematic'].includes(v)],
    mass: [0, nonnegative],
    linearDamping: [0, nonnegative],
    angularDamping: [0, nonnegative],
    gravityScale: [1, Number.isFinite],
    lockPosition: [[false, false, false], (v) => triple(v, boolean)],
    lockRotation: [[false, false, false], (v) => triple(v, boolean)],
    ccd: [false, boolean],
  });
}

export function jointSettings(data = {}) {
  return read('joint', data, {
    jointType: ['fixed', (v) => ['fixed', 'hinge', 'slider', 'ball', 'spring'].includes(v)],
    connectedBody: [null, (v) => v === null || (typeof v === 'string' && v.length > 0)],
    anchor: [[0, 0, 0], (v) => triple(v, Number.isFinite)],
    connectedAnchor: [[0, 0, 0], (v) => triple(v, Number.isFinite)],
    axis: [[0, 1, 0], (v) => triple(v, Number.isFinite)],
    restLength: [1, nonnegative],
    stiffness: [100, nonnegative],
    damping: [5, nonnegative],
    collide: [false, boolean],
  });
}

export const characterCollider = { shape: 'capsule' };

export function characterSettings(data = {}) {
  const angle = (n) => nonnegative(n) && n <= 90;
  return read('character-controller', data, {
    skinWidth: [0.01, positive],
    slide: [true, boolean],
    maxSlope: [45, angle],
    slideSlope: [45, angle],
    stepHeight: [0.3, nonnegative],
    stepWidth: [0.2, positive],
    snapToGround: [0.2, nonnegative],
    gravityScale: [1, nonnegative],
  });
}
