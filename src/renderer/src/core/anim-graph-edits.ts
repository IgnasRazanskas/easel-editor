import {
  ANY_STATE,
  defaultParameterValue,
  RESERVED_STATE_NAMES,
  type AnimCondition,
  type AnimGraph,
  type AnimParameter,
  type AnimParameterType,
  type AnimState,
  type AnimTransition,
} from '../../../shared/anim-graph';
import { uniqueName } from './naming';

/*
 * Edits of animation graphs. Each returns a changed copy that is still valid: what refers to a state
 * or parameter follows when that is renamed, and goes when that is removed.
 */

type Graph = Readonly<AnimGraph>;

/** A node of the graph: the index of a state, or the one for transitions from every state. */
export type GraphNode = number | 'any';

/** How long a new transition blends the clips, in seconds. */
const NEW_DURATION = 0.2;

/** What transitions call a node. Empty if there is no such state. */
export function nodeName(graph: Graph, node: GraphNode): string {
  return node === 'any' ? ANY_STATE : (graph.states[node]?.name ?? '');
}

/** Adds a state. It starts the graph if it is the first one. Its name is made one that is free. */
export function addState(graph: Graph, state: Partial<AnimState>): AnimGraph {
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
export function changeState(graph: Graph, index: number, change: Partial<AnimState>): AnimGraph {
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
export function removeState(graph: Graph, index: number): AnimGraph {
  const name = graph.states[index]?.name;
  const states = graph.states.filter((_, i) => i !== index);
  return {
    ...graph,
    states,
    start: graph.start === name ? (states[0]?.name ?? null) : graph.start,
    transitions: graph.transitions.filter(({ from, to }) => from !== name && to !== name),
  };
}

export function moveNode(graph: Graph, node: GraphNode, position: [number, number]): AnimGraph {
  if (node === 'any') return { ...graph, anyPosition: position };
  return changeState(graph, node, { position });
}

/** Adds a transition without conditions, which is the last one to be considered. */
export function addTransition(graph: Graph, from: string, to: string): AnimGraph {
  const added = { from, to, duration: NEW_DURATION, exitTime: null, conditions: [] };
  return { ...graph, transitions: [...graph.transitions, added] };
}

export function changeTransition(
  graph: Graph,
  index: number,
  change: Partial<AnimTransition>,
): AnimGraph {
  const before = graph.transitions[index];
  if (!before) return graph;
  return { ...graph, transitions: graph.transitions.with(index, { ...before, ...change }) };
}

export function removeTransition(graph: Graph, index: number): AnimGraph {
  return { ...graph, transitions: graph.transitions.filter((_, i) => i !== index) };
}

/** The indices of the transitions from a state, in the order in which they are considered. */
export function transitionsFrom(graph: Graph, state: string): number[] {
  return graph.transitions.flatMap(({ from }, index) => (from === state ? [index] : []));
}

/** Considers a transition before the one that now comes before it, of those from the same state. */
export function raiseTransition(graph: Graph, index: number): AnimGraph {
  const transition = graph.transitions[index];
  const other = transitionsFrom(graph, transition?.from ?? '').findLast((i) => i < index);
  if (!transition || other === undefined) return graph;
  const transitions = graph.transitions.with(index, graph.transitions[other]!);
  return { ...graph, transitions: transitions.with(other, transition) };
}

/** Adds a parameter with a name that is free. */
export function addParameter(graph: Graph, type: AnimParameterType): AnimGraph {
  const name = uniqueName('parameter', Object.keys(graph.parameters));
  const parameter = { type, value: defaultParameterValue(type) };
  return { ...graph, parameters: { ...graph.parameters, [name]: parameter } };
}

/**
 * Changes a parameter. A new name has to be free. A new type gives it, and the conditions on it, a
 * value of that type.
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
  return {
    ...graph,
    parameters: Object.fromEntries(
      Object.entries(graph.parameters).map(([key, parameter]) =>
        key === name ? [newName, { type, value: whole(value) }] : [key, parameter],
      ),
    ),
    transitions: changeConditions(graph, (condition) => {
      if (condition.parameter !== name) return condition;
      if (!isSameKind) return newCondition(newName, type);
      return { ...condition, parameter: newName, value: whole(condition.value) };
    }),
  };
}

/** Removes a parameter and the conditions on it. */
export function removeParameter(graph: Graph, name: string): AnimGraph {
  const kept = Object.entries(graph.parameters).filter(([key]) => key !== name);
  return {
    ...graph,
    parameters: Object.fromEntries(kept),
    transitions: changeConditions(graph, (c) => (c.parameter === name ? null : c)),
  };
}

/** What a condition on a parameter is until the user changes it. */
export function newCondition(parameter: string, type: AnimParameterType): AnimCondition {
  return isNumeric(type) ? { parameter, is: '>', value: 0 } : { parameter, is: '==', value: true };
}

function changeConditions(
  graph: Graph,
  change: (condition: AnimCondition) => AnimCondition | null,
): AnimTransition[] {
  return graph.transitions.map((transition) => ({
    ...transition,
    conditions: transition.conditions.flatMap((condition) => change(condition) ?? []),
  }));
}

function isNumeric(type: AnimParameterType): boolean {
  return type === 'number' || type === 'integer';
}
