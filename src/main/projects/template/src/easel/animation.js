import { AnimComponent, AnimTrack } from 'playcanvas';

/**
 * Blend trees and layers of animations, for the graphs of the Easel editor. The engine has both, but
 * its layers cannot fade to the ones below them, a blend tree stops when a parameter is outside of its
 * clips, and those clips get out of step. So this decides how the clips of a layer are mixed.
 *
 * It uses parts of the engine that it keeps to itself, which can change with a newer version of it.
 *
 * @typedef {import('playcanvas').AnimComponentLayer} AnimComponentLayer
 */

/** Moves nothing, for states without a clip. Unlike the empty track of the engine, copies keep it. */
export const NO_CLIP = new AnimTrack('No Clip', Number.MAX_VALUE, [], [], []);
/** The same among the clips of a blend tree, whose lengths are mixed too. */
export const NO_BLEND_CLIP = new AnimTrack('No Clip', 1, [], [], []);

/** What the first animation of a component found, by the path of what it moves. */
const restPoses = new WeakMap();
/** The node of a blend tree that a clip of the engine plays, or null for the clip of a state. */
const nodes = new WeakMap();

// Only once, also if a script imports a second copy of this file.
const IS_EXTENDED = Symbol.for('easel.animation');
if (!AnimComponent.prototype[IS_EXTENDED]) {
  const { _addLayer } = AnimComponent.prototype;
  Object.defineProperty(AnimComponent.prototype, IS_EXTENDED, { value: true });
  // Everything that makes layers calls this, also the copy of an entity.
  AnimComponent.prototype._addLayer = function (data) {
    const layer = _addLayer.call(this, data);
    extendLayer(this, layer, data.moves);
    return layer;
  };
}

/**
 * @param {AnimComponent} component
 * @param {AnimComponentLayer} layer
 * @param {string[]} [moves] - The objects that it moves, by their names or paths. All without them.
 */
function extendLayer(component, layer, moves = []) {
  const controller = layer._controller;
  const evaluator = controller.animEvaluator;
  const index = component.layers.indexOf(layer);
  if (moves.length > 0) keepToMask(evaluator._binder, moves);

  const trees = Object.values(controller._states)
    .map((state) => state._blendTree)
    .filter((node) => node._children);
  const resets = trees.map((tree) => followParameters(tree, component.findParameter));
  const children = new Map(
    trees.flatMap((tree) => tree._children.map((child) => [child.name, child])),
  );
  const { assignAnimation } = controller;
  controller.assignAnimation = function (path, track, ...rest) {
    // The copy of an entity gets its clips, and then the engine empties all that are not assets of it.
    const { animations = [] } = this._states[path] ?? {};
    if (track === AnimTrack.EMPTY && animations.some(({ animTrack }) => animTrack)) return;
    // It also names the clips of a tree without their state.
    assignAnimation.call(this, children.get(path)?.path ?? path, track, ...rest);
    for (const reset of resets) reset();
  };
  evaluator.update = (dt) => {
    moveClips(evaluator, children, dt);
    applyLayer(component, layer, index, evaluator);
  };
}

/** Clips do not find the objects outside of a mask. */
function keepToMask(binder, moves) {
  const isActive = binder._isPathActive;
  binder._isPathActive = function (path) {
    const objects = `/${path.entityPath.join('/')}/`;
    return moves.some((name) => objects.includes(`/${name}/`)) && isActive.call(this, path);
  };
}

// --- Blend trees -------------------------------------------------------------------------------

/**
 * How much of each clip there is in a mix.
 * @param {readonly { x: number, y: number }[]} points - Where only that clip plays.
 * @returns {number[]} From 0 to 1 for each of them, and 1 together.
 */
export function blendWeights(points, x, y) {
  // Each clip gets less on the way to every other one, and nothing behind it. Along a line, that mixes
  // the two that the value is between, and beyond the last one only that one plays.
  const weights = points.map((from) => {
    let weight = 1;
    for (const to of points) {
      const [dx, dy] = [to.x - from.x, to.y - from.y];
      const length = dx * dx + dy * dy;
      if (length === 0) continue; // itself, or another one at the same place
      weight = Math.min(weight, 1 - ((x - from.x) * dx + (y - from.y) * dy) / length);
    }
    return Math.max(weight, 0);
  });
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return weights.map((weight) => (total > 0 ? weight / total : 1 / points.length));
}

/**
 * Makes a blend tree of the engine mix its clips by {@link blendWeights}. They all take the same time,
 * which is a mix of theirs, so that a step of a walk and one of a run begin and end together.
 * @returns {() => void} Call it when a clip of the tree was replaced.
 */
function followParameters(tree, findParameter) {
  const clips = tree._children;
  const points = clips.map(({ point }) => ({ x: point.x, y: point.y }));
  const valueOf = (name) => Number(findParameter(name)?.value) || 0;
  let known = [];
  tree.calculateWeights = () => {
    const [x, y] = tree._parameters.map(valueOf);
    const { speed } = tree._state;
    if (known[0] === x && known[1] === y && known[2] === speed) return;
    if (clips.some(({ animTrack }) => !animTrack)) return; // not all are assigned yet
    known = [x, y, speed];
    const weights = blendWeights(points, x, y);
    const lengths = clips.map((clip) => clip.animTrack.duration / clip.absoluteSpeed);
    const length = lengths.reduce((sum, seconds, i) => sum + seconds * weights[i], 0);
    clips.forEach((clip, i) => {
      clip.weight = weights[i];
      clip.weightedSpeed = length > 0 ? (speed * lengths[i]) / length : speed;
    });
  };
  return () => (known = []);
}

// --- Mixing ------------------------------------------------------------------------------------

/** Moves the clips of a layer on, and mixes what they do to each object. */
function moveClips(evaluator, children, dt) {
  /** How far the blend tree is that the current clips are of, from 0 to 1. */
  let phase = 0;
  evaluator._clips.forEach((clip, i) => {
    if (!nodes.has(clip)) nodes.set(clip, children.get(clip.name.split('.')[0]) ?? null);
    const node = nodes.get(clip);
    const { blendWeight: weight } = clip;
    const { duration } = clip.track;
    let isFirst = false;
    if (node) {
      node.parent.calculateWeights();
      clip.speed = node.speed;
      // The first clip of a tree always moves on, and the others are where it is.
      isFirst = node.parent._children[0] === node;
      if (isFirst) phase = duration > 0 ? clip.time / duration : 0;
      else clip.time = phase * duration;
    }
    if (weight > 0 || isFirst) clip._update(dt);
    if (weight > 0) mix(evaluator._inputs[i], evaluator._outputs[i], weight);
  });
}

function mix(inputs, outputs, weight) {
  for (let i = 0; i < inputs.length; i++) {
    const output = outputs[i];
    output.total = (output.total ?? 0) + weight;
    // Of the ones so far, this makes each count as much as its weight.
    blend(output.value, inputs[i], weight / output.total, output.target.type === 'quaternion');
  }
}

function blend(value, next, amount, isRotation) {
  let dot = 0;
  if (isRotation) for (let i = 0; i < 4; i++) dot += value[i] * next[i];
  const add = dot < 0 ? -amount : amount; // the short way around
  const keep = 1 - amount;
  for (let i = 0; i < value.length; i++) value[i] = value[i] * keep + next[i] * add;
  if (!isRotation) return;
  const length = Math.hypot(...value) || 1;
  for (let i = 0; i < 4; i++) value[i] /= length;
}

/**
 * Puts what a layer does on top of the layers below it. A layer only counts as much as clips of it
 * move an object, so while it goes to a state without a clip, it fades to what is below it.
 */
function applyLayer(component, layer, index, evaluator) {
  for (const path in evaluator._targets) {
    const output = evaluator._targets[path];
    const { target, value, total = 0 } = output;
    output.total = 0;
    if (!target.usesLayerBlending) {
      if (total > 0) target.set(value);
      continue;
    }
    const shared = component.targets[path];
    if (!shared.path) {
      shared.path = path;
      shared.baseValue = restPoseOf(component, path, target);
      shared.setter = target.set;
    }
    // The layers come in their order, so this is a new frame.
    if (index <= (shared.lastLayer ?? index)) shared.counter = 0;
    shared.lastLayer = index;
    if (shared.dirty) shared.updateWeights();
    output.isMoved ||= total > 0;
    if (!component.normalizeWeights) {
      // The first layer has none below it. What its clips do not move stays where it is.
      const share = index === 0 ? Number(output.isMoved) : Math.min(total, 1);
      shared.weights[index] = layer.weight * share;
    }
    const isSeen = shared.getWeight(index) > 0;
    shared.updateValue(index, value);
    // Nobody else puts back what only this layer moved.
    if (!isSeen && output.wasSeen && shared.counter === 0) shared.setter(shared.value);
    output.wasSeen = isSeen;
    shared.counter++;
  }
}

/** Where something was before any animation, also when the component looks for its objects again. */
function restPoseOf(component, path, target) {
  if (!restPoses.has(component)) restPoses.set(component, new Map());
  const poses = restPoses.get(component);
  if (!poses.has(path)) poses.set(path, target.get());
  return poses.get(path);
}
