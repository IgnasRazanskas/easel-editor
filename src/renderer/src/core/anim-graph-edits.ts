import {
  ANY_STATE,
  BASE_LAYER,
  defaultParameterValue,
  EMPTY_ANIM_STATES,
  isNumeric,
  RESERVED_STATE_NAMES,
  type AnimCondition,
  type AnimGraph,
  type AnimLayer,
  type AnimParameter,
  type AnimParameterType,
  type AnimState,
  type AnimStates,
  type AnimTransition,
  type BlendTree,
} from '../../../shared/anim-graph';
import { uniqueName } from './naming';

/*
 * Edits of animation graphs. Each returns a changed copy that is still valid: what refers to a state
 * or parameter follows when that is renamed, and goes when that is removed. Edits of states and
 * transitions work on the graph, for its first layer, and on each of the layers above it.
 */

type Graph = Readonly<AnimGraph>;
type States = Readonly<AnimStates>;

/** A node of the graph: the index of a state, or the one for transitions from every state. */
export type GraphNode = number | 'any';

/** How long a new transition blends the clips, in seconds. */
const NEW_DURATION = 0.2;

/** What transitions call a node. Empty if there is no such state. */
export function nodeName(graph: States, node: GraphNode): string {
  return node === 'any' ? ANY_STATE : (graph.states[node]?.name ?? '');
}

/** Adds a state. It starts the graph if it is the first one. Its name is made one that is free. */
export function addState<T extends States>(graph: T, state: Partial<AnimState>): T {
  const wanted = state.name?.replaceAll('.', '_').trim() || 'New State';
  const taken = [...graph.states.map(({ name }) => name), ...RESERVED_STATE_NAMES];
  const name = uniqueName(wanted, taken);
  const added: AnimState = {
    clip: null,
    speed: 1,
    loop: true,
    position: [0, 0],
    ...state,
    name,
  };
  return { ...graph, states: [...graph.states, added], start: graph.start ?? name };
}

/** Changes a state. A new name has to be free. */
export function changeState<T extends States>(
  graph: T,
  index: number,
  change: Partial<AnimState>,
): T {
  const before = graph.states[index];
  if (!before) return graph;
  const after = { ...before, ...change };
  const follow = (name: string): string => (name === before.name ? after.name : name);
  return {
    ...graph,
    states: graph.states.with(index, after),
    start: graph.start === null ? null : follow(graph.start),
    transitions: graph.transitions.map((transition) => {
      return { ...transition, from: follow(transition.from), to: follow(transition.to) };
    }),
  };
}

/** Removes a state and its transitions. If the graph began with it, the first of the others does. */
export function removeState<T extends States>(graph: T, index: number): T {
  const name = graph.states[index]?.name;
  const states = graph.states.filter((_, i) => i !== index);
  return {
    ...graph,
    states,
    start: graph.start === name ? (states[0]?.name ?? null) : graph.start,
    transitions: graph.transitions.filter(({ from, to }) => from !== name && to !== name),
  };
}

export function moveNode<T extends States>(
  graph: T,
  node: GraphNode,
  position: [number, number],
): T {
  if (node === 'any') return { ...graph, anyPosition: position };
  return changeState(graph, node, { position });
}

/** Adds a transition without conditions, which is the last one to be considered. */
export function addTransition<T extends States>(graph: T, from: string, to: string): T {
  const added = { from, to, duration: NEW_DURATION, exitTime: null, conditions: [] };
  return { ...graph, transitions: [...graph.transitions, added] };
}

export function changeTransition<T extends States>(
  graph: T,
  index: number,
  change: Partial<AnimTransition>,
): T {
  const before = graph.transitions[index];
  if (!before) return graph;
  return { ...graph, transitions: graph.transitions.with(index, { ...before, ...change }) };
}

export function removeTransition<T extends States>(graph: T, index: number): T {
  return { ...graph, transitions: graph.transitions.filter((_, i) => i !== index) };
}

/** The indices of the transitions from a state, in the order in which they are considered. */
export function transitionsFrom(graph: States, state: string): number[] {
  return graph.transitions.flatMap(({ from }, index) => (from === state ? [index] : []));
}

/** Considers a transition before the one that now comes before it, of those from the same state. */
export function raiseTransition<T extends States>(graph: T, index: number): T {
  const transition = graph.transitions[index];
  const other = transitionsFrom(graph, transition?.from ?? '').findLast((i) => i < index);
  if (!transition || other === undefined) return graph;
  const transitions = graph.transitions.with(index, graph.transitions[other]!);
  return { ...graph, transitions: transitions.with(other, transition) };
}

// --- Blend trees -------------------------------------------------------------------------------

/** The parameters that clips can be blended by. */
export function numberParameters({ parameters }: Graph): string[] {
  return Object.keys(parameters).filter((name) => isNumeric(parameters[name]?.type));
}

/**
 * Makes a state play a mix of clips instead of one. Its clip becomes the first of the mix.
 * @param parameter What the clips are blended by.
 */
export function blendState<T extends States>(graph: T, index: number, parameter: string | null): T {
  const state = graph.states[index];
  if (!state || state.blend) return graph;
  const blend: BlendTree = { x: parameter, y: null, clips: [] };
  if (state.clip !== null) blend.clips = [{ clip: state.clip, x: 0, y: 0, speed: 1 }];
  return changeState(graph, index, { clip: null, blend });
}

/** Makes a state play the first clip of its mix alone. */
export function unblendState<T extends States>(graph: T, index: number): T {
  const state = graph.states[index];
  if (!state?.blend) return graph;
  const { blend, ...rest } = state;
  const clip = blend.clips[0]?.clip ?? null;
  return { ...graph, states: graph.states.with(index, { ...rest, clip }) };
}

/** Changes the mix of a state that has one. */
export function changeBlend<T extends States>(
  graph: T,
  index: number,
  change: (blend: BlendTree) => Partial<BlendTree>,
): T {
  const { blend } = graph.states[index] ?? {};
  if (!blend) return graph;
  return changeState(graph, index, { blend: { ...blend, ...change(blend) } });
}

/** Adds a clip to the mix of a state, at a value above those of the others. */
export function addBlendClip<T extends States>(graph: T, index: number): T {
  return changeBlend(graph, index, ({ clips }) => {
    const x = clips.length === 0 ? 0 : Math.max(...clips.map((other) => other.x)) + 1;
    return { clips: [...clips, { clip: null, x, y: 0, speed: 1 }] };
  });
}

// --- Layers ------------------------------------------------------------------------------------

/** The states of a layer: those of the graph for 0, and of the layers above it for the others. */
export function statesOf(graph: Graph, layer: number): States {
  return graph.layers[layer - 1] ?? graph;
}

/** Changes the states of a layer, which are found like in {@link statesOf}. */
export function changeStates(
  graph: Graph,
  layer: number,
  change: <T extends States>(states: T) => T,
): AnimGraph {
  const states = graph.layers[layer - 1];
  if (!states) return change(graph);
  return { ...graph, layers: graph.layers.with(layer - 1, change(states)) };
}

/** Adds a layer above the others. It has a state that lets the ones below it through. */
export function addLayer(graph: Graph): AnimGraph {
  const name = uniqueName('New Layer', [BASE_LAYER, ...graph.layers.map((layer) => layer.name)]);
  const states = addState(EMPTY_ANIM_STATES, { name: 'Nothing' });
  const layer: AnimLayer = { name, weight: 1, mode: 'override', mask: [], ...states };
  return { ...graph, layers: [...graph.layers, layer] };
}

/** Changes a layer above the first one. A new name has to be free. */
export function changeLayer(graph: Graph, layer: number, change: Partial<AnimLayer>): AnimGraph {
  const before = graph.layers[layer - 1];
  if (!before) return graph;
  return { ...graph, layers: graph.layers.with(layer - 1, { ...before, ...change }) };
}

export function removeLayer(graph: Graph, layer: number): AnimGraph {
  return { ...graph, layers: graph.layers.filter((_, i) => i !== layer - 1) };
}

/** Puts a layer on top of the one that is above it now. The first one stays the first. */
export function raiseLayer(graph: Graph, layer: number): AnimGraph {
  const [lower, upper] = [graph.layers[layer - 1], graph.layers[layer]];
  if (!lower || !upper) return graph;
  return { ...graph, layers: graph.layers.with(layer - 1, upper).with(layer, lower) };
}

// --- Parameters --------------------------------------------------------------------------------

/** Adds a parameter with a name that is free. */
export function addParameter(graph: Graph, type: AnimParameterType): AnimGraph {
  const name = uniqueName('parameter', Object.keys(graph.parameters));
  const parameter = { type, value: defaultParameterValue(type) };
  return { ...graph, parameters: { ...graph.parameters, [name]: parameter } };
}

/**
 * Changes a parameter. A new name has to be free. A new type gives it, and the conditions on it, a
 * value of that type. Blend trees forget it if it is not a number any more.
 */
export function changeParameter(
  graph: Graph,
  name: string,
  change: Partial<AnimParameter & { name: string }>,
): AnimGraph {
  const before = graph.parameters[name];
  if (!before) return graph;
  const { name: newName = name, type = before.type } = change;
  const isSameKind = type === before.type || (isNumeric(type) && isNumeric(before.type));
  const value = change.value ?? (isSameKind ? before.value : defaultParameterValue(type));
  const whole = (n: boolean | number): boolean | number =>
    type === 'integer' && typeof n === 'number' ? Math.round(n) : n;
  const parameters = Object.fromEntries(
    Object.entries(graph.parameters).map(([key, parameter]) =>
      key === name ? [newName, { type, value: whole(value) }] : [key, parameter],
    ),
  );
  const changeCondition = (condition: AnimCondition): AnimCondition => {
    if (!isSameKind) return newCondition(newName, type);
    return { ...condition, parameter: newName, value: whole(condition.value) };
  };
  const blendedBy = isNumeric(type) ? newName : null;
  return { ...followParameter(graph, name, changeCondition, blendedBy), parameters };
}

/** Removes a parameter and the conditions on it. Blend trees do without it. */
export function removeParameter(graph: Graph, name: string): AnimGraph {
  const kept = Object.entries(graph.parameters).filter(([key]) => key !== name);
  const parameters = Object.fromEntries(kept);
  return { ...followParameter(graph, name, () => null, null), parameters };
}

/** What a condition on a parameter is until the user changes it. */
export function newCondition(parameter: string, type: AnimParameterType): AnimCondition {
  return isNumeric(type) ? { parameter, is: '>', value: 0 } : { parameter, is: '==', value: true };
}

/**
 * Changes what the states and transitions of all layers use a parameter for.
 * @param changeCondition Null removes the condition.
 * @param blendedBy What blend trees use instead of it.
 */
function followParameter(
  graph: Graph,
  name: string,
  changeCondition: (condition: AnimCondition) => AnimCondition | null,
  blendedBy: string | null,
): AnimGraph {
  const follow = (axis: string | null): string | null => (axis === name ? blendedBy : axis);
  const inLayer = <T extends States>(layer: T): T => ({
    ...layer,
    states: layer.states.map((state) => {
      const { blend } = state;
      if (!blend) return state;
      return { ...state, blend: { ...blend, x: follow(blend.x), y: follow(blend.y) } };
    }),
    transitions: layer.transitions.map((transition) => ({
      ...transition,
      conditions: transition.conditions.flatMap((condition) =>
        condition.parameter === name ? (changeCondition(condition) ?? []) : condition,
      ),
    })),
  });
  return { ...inLayer(graph), layers: graph.layers.map(inLayer) };
}
