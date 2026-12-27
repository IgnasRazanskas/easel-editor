import { AnimComponent, AnimTrack } from 'playcanvas';

/**
 * Blend trees and layers of animations, for the graphs of the Easel editor. The engine has both, but
 * its layers cannot fade to the ones below them, a blend tree stops when a parameter is outside of its
 * clips, and those clips get out of step. So this decides how the clips of a layer are mixed.
 *
 * It also tells scripts about the events in clips. The engine does that for every clip of a blend tree,
 * and sometimes twice for the last frame.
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

/** The events that the clips of the component that is updated now have passed. */
let passed = [];
/** In seconds. An event at the time of a frame counts for the next one, also if it is rounded. */
const TOLERANCE = 1e-6;

// Only once, also if a script imports a second copy of this file.
const IS_EXTENDED = Symbol.for('easel.animation');
if (!AnimComponent.prototype[IS_EXTENDED]) {
  const { _addLayer, update } = AnimComponent.prototype;
  Object.defineProperty(AnimComponent.prototype, IS_EXTENDED, { value: true });
  // Everything that makes layers calls this, also the copy of an entity.
  AnimComponent.prototype._addLayer = function (data) {
    const layer = _addLayer.call(this, data);
    extendLayer(this, layer, data.moves);
    return layer;
  };
  AnimComponent.prototype.update = function (dt) {
    const others = passed;
    const events = (passed = []);
    update.call(this, dt);
    passed = others;
    // Only now, because scripts can change anything, such as the state or the parameters.
    for (const event of events) {
      if (this.entity.anim !== this) break; // a script removed it
      this.fire(event.name, event);
    }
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
  const { update } = controller;
  controller._eventHandler = null; // the engine would fire them too
  controller.update = function (dt) {
    const before = evaluator._clips.some(hasEvents) ? [...evaluator._clips] : [];
    const start = passed.length;
    update.call(this, dt);
    // A transition that is over takes away clips, which got this far in the same moment.
    const gone = before.filter((clip) => !evaluator._clips.includes(clip));
    if (gone.length > 0) passed.splice(start, 0, ...eventsOf(layer, gone, dt, true));
  };
  evaluator.update = (dt) => {
    keepInStep(evaluator._clips, children);
    if (evaluator._clips.some(hasEvents)) passed.push(...eventsOf(layer, evaluator._clips, dt));
    moveClips(evaluator, dt);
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

/** Puts all clips of a blend tree where its first one is. */
function keepInStep(clips, children) {
  /** How far the tree is that the current clips are of, from 0 to 1. */
  let phase = 0;
  for (const clip of clips) {
    if (!nodes.has(clip)) nodes.set(clip, children.get(clip.name.split('.')[0]) ?? null);
    const node = nodes.get(clip);
    if (!node) continue;
    node.parent.calculateWeights();
    clip.speed = node.speed;
    const { duration } = clip.track;
    if (isFirst(clip)) phase = duration > 0 ? clip.time / duration : 0;
    else clip.time = phase * duration;
  }
}

/** Whether it is the first clip of a blend tree. */
function isFirst(clip) {
  const node = nodes.get(clip);
  return Boolean(node) && node.parent._children[0] === node;
}

// --- Events ------------------------------------------------------------------------------------

function hasEvents(clip) {
  return clip.track.events.length > 0;
}

/**
 * The events that clips of a layer pass in some seconds. Those of a blend tree do the same at the same
 * time, such as a step, so only the one that is seen most counts.
 * @param isEnd - Whether there is no next frame for the events at the end of this one.
 */
function eventsOf(layer, clips, dt, isEnd = false) {
  if (layer.weight === 0) return [];
  const counting = [];
  for (const clip of clips) {
    const isSameTree = nodes.get(clip) && !isFirst(clip);
    if (!isSameTree) counting.push(clip);
    else if (clip.blendWeight > counting.at(-1).blendWeight) counting[counting.length - 1] = clip;
  }
  return counting.flatMap((clip) => {
    const { track, name, speed, blendWeight } = clip;
    if (!clip._playing || !(blendWeight > 0)) return [];
    const [state] = nodes.get(clip)?.path.split('.') ?? name.split('.');
    return track.events
      .filter(({ time }) => isPassed(time, clip, speed * dt, isEnd))
      .map((event) => ({ track, ...event, layer: layer.name, state }));
  });
}

/** Whether a clip gets to a time in it when it moves on, once in every round. */
function isPassed(time, { time: now, loop, track: { duration } }, step, isEnd) {
  if (!(duration > 0) || step === 0) return false;
  // A clip that is played backwards is like one with everything the other way around.
  const at = (seconds) => (step > 0 ? seconds : duration - seconds);
  const from = at(now) - TOLERANCE;
  const next = at(Math.min(Math.max(time, 0), duration));
  const rounds = loop ? Math.max(0, Math.ceil((from - next) / duration)) : 0;
  const position = next + rounds * duration;
  const to = from + Math.abs(step) + (isEnd ? 2 * TOLERANCE : 0);
  return position >= from && position < to;
}

// --- Mixing ------------------------------------------------------------------------------------

/** Moves the clips of a layer on, and mixes what they do to each object. */
function moveClips(evaluator, dt) {
  evaluator._clips.forEach((clip, i) => {
    const { blendWeight: weight } = clip;
    // The first clip of a tree always moves on, because the others follow it.
    if (weight > 0 || isFirst(clip)) clip._update(dt);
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
