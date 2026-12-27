import { isRecord } from './records';

/** Animation state graphs are saved as `Name.animgraph.json`. */
export const ANIM_GRAPH_FILE_EXTENSION = 'animgraph.json';

const ANIM_GRAPH_FORMAT = 'easel-anim-graph';
const ANIM_GRAPH_VERSION = 1;

/** What `from` of a transition is to go from every state. No state can have this name. */
export const ANY_STATE = 'Any';

/** Names that the engine uses for states of its own, and the one above. */
export const RESERVED_STATE_NAMES: readonly string[] = [ANY_STATE, 'ANY', 'START', 'END'];

/** The name of the first layer, which is the only one of most graphs. */
export const BASE_LAYER = 'Base';

export const PARAMETER_TYPES = ['boolean', 'number', 'integer', 'trigger'] as const;
export const OPERATORS = ['==', '!=', '>', '>=', '<', '<='] as const;
/** A layer replaces what the layers before it do, or is added to that. */
export const LAYER_MODES = ['override', 'additive'] as const;

export type AnimParameterType = (typeof PARAMETER_TYPES)[number];
export type AnimOperator = (typeof OPERATORS)[number];
export type AnimLayerMode = (typeof LAYER_MODES)[number];

/** A value that scripts set to decide which clip plays. A trigger is on until a transition uses it. */
export interface AnimParameter {
  type: AnimParameterType;
  /** The value at the start. */
  value: boolean | number;
}

/** One of the clips that a {@link BlendTree} mixes. */
export interface BlendClip {
  /** Path of a clip below `public`. Null is one that is not chosen yet, which moves nothing. */
  clip: string | null;
  /** What the parameters have to be for only this clip to play. */
  x: number;
  y: number;
  /** Above 0. */
  speed: number;
}

/**
 * Mixes clips by one or two parameters, such as idle, walk and run by the speed. All of them are at the
 * same part of their way, so that feet stay in step.
 */
export interface BlendTree {
  /** The number that {@link BlendClip.x} is compared with. Null counts as 0. */
  x: string | null;
  /** The one for {@link BlendClip.y}. Null blends the clips along one line. */
  y: string | null;
  clips: BlendClip[];
}

/** Plays one clip, or a mix of several. */
export interface AnimState {
  name: string;
  /**
   * Path of a clip below `public`. Null keeps the pose of the model, and on a layer above others it
   * lets them through. It is always null if there is a {@link blend}.
   */
  clip: string | null;
  /** Plays a mix of clips instead of one. */
  blend?: BlendTree;
  speed: number;
  loop: boolean;
  /** Where the state is in the editor of the graph. */
  position: [number, number];
}

export interface AnimCondition {
  parameter: string;
  is: AnimOperator;
  value: boolean | number;
}

/** When to go from one state to another, and how. */
export interface AnimTransition {
  /** The name of a state, or {@link ANY_STATE}. */
  from: string;
  to: string;
  /** How long it takes to blend the clips, in seconds. */
  duration: number;
  /**
   * How much of the clip has to be played first: 1 is to its end, 0.5 to its middle. Null does not
   * wait.
   */
  exitTime: number | null;
  /** All of them have to be met. Without conditions it goes on after the exit time. */
  conditions: AnimCondition[];
}

/**
 * Decides which clip plays. Where several transitions are possible, the first one is taken, and
 * those of the state itself before those of {@link ANY_STATE}.
 */
export interface AnimStates {
  /** The state to begin with. Null only if there are no states. */
  start: string | null;
  states: AnimState[];
  transitions: AnimTransition[];
  /** Where {@link ANY_STATE} is in the editor of the graph. */
  anyPosition: [number, number];
}

/** Plays states of its own at the same time as the layers before it, on all or only some objects. */
export interface AnimLayer extends AnimStates {
  name: string;
  /** How much of it is seen, from 0 to 1. */
  weight: number;
  mode: AnimLayerMode;
  /**
   * The objects that it moves, with everything in them, by their name or their path below the object
   * with the Anim component. An empty list means all of them.
   */
  mask: string[];
}

/** The states of the first layer, the layers above it, and the parameters that all of them use. */
export interface AnimGraph extends AnimStates {
  parameters: Record<string, AnimParameter>;
  layers: AnimLayer[];
}

export const EMPTY_ANIM_STATES: Readonly<AnimStates> = {
  start: null,
  states: [],
  transitions: [],
  anyPosition: [0, -100], // above the first state
};

export const EMPTY_ANIM_GRAPH: Readonly<AnimGraph> = {
  parameters: {},
  ...EMPTY_ANIM_STATES,
  layers: [],
};

export function defaultParameterValue(type: AnimParameterType): boolean | number {
  return type === 'boolean' || type === 'trigger' ? false : 0;
}

/** Whether a type of parameter is a number, which clips can be blended by. */
export function isNumeric(type: AnimParameterType | undefined): boolean {
  return type === 'number' || type === 'integer';
}

/** Says why a state cannot have this name, or null if it can. */
export function stateNameProblem(name: string, others: readonly string[]): string | null {
  if (name.trim() === '') return 'A state needs a name.';
  if (RESERVED_STATE_NAMES.includes(name)) return `A state cannot be named ${name}.`;
  if (name.includes('.')) return 'The name of a state cannot have a dot in it.'; // like a path
  return others.includes(name) ? `There already is a state named ${name}.` : null;
}

/** Says why a parameter cannot have this name, or null if it can. */
export function parameterNameProblem(name: string, others: readonly string[]): string | null {
  if (name.trim() === '') return 'A parameter needs a name.';
  return others.includes(name) ? `There already is a parameter named ${name}.` : null;
}

/** Says why a layer above the first one cannot have this name, or null if it can. */
export function layerNameProblem(name: string, others: readonly string[]): string | null {
  if (name.trim() === '') return 'A layer needs a name.';
  if (name === BASE_LAYER) return `Only the first layer is named ${BASE_LAYER}.`;
  return others.includes(name) ? `There already is a layer named ${name}.` : null;
}

/** The states of all layers, those of the first one before the others. */
export function layersOf(graph: Readonly<AnimGraph>): readonly Readonly<AnimStates>[] {
  return [graph, ...graph.layers];
}

/** The paths of the clips that states play, each of them once. */
export function clipsOf(states: readonly Readonly<AnimState>[]): string[] {
  const all = states.flatMap(({ clip, blend }) => (blend ? blend.clips.map((c) => c.clip) : clip));
  return [...new Set(all.filter((clip) => clip !== null))];
}

/** Reads the file of a graph. Throws an error for the user if something in it is wrong. */
export function parseAnimGraph(text: string): AnimGraph {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new Error(`Not valid JSON: ${(error as Error).message}`, { cause: error });
  }
  if (!isRecord(data) || data['format'] !== ANIM_GRAPH_FORMAT) {
    throw new Error(`Not an Easel animation graph (format is not "${ANIM_GRAPH_FORMAT}")`);
  }
  if (data['version'] !== ANIM_GRAPH_VERSION) {
    throw new Error(`Unsupported animation graph version ${String(data['version'])}`);
  }
  const parameters = readParameters(data['parameters'] ?? {});
  return {
    parameters,
    ...readLayerStates(data, parameters, ''),
    layers: readLayers(data['layers'] ?? [], parameters),
  };
}

function readParameters(value: unknown): AnimGraph['parameters'] {
  if (!isRecord(value)) throw new Error('parameters must be an object');
  const entries = Object.entries(value).map(([name, raw]): [string, AnimParameter] => {
    const { type, value: start } = isRecord(raw) ? raw : {};
    if (!PARAMETER_TYPES.includes(type as AnimParameterType)) {
      throw new Error(`parameters.${name}.type must be one of ${PARAMETER_TYPES.join(', ')}`);
    }
    const known = type as AnimParameterType;
    const fallback = defaultParameterValue(known);
    if (start !== undefined && typeof start !== typeof fallback) {
      throw new Error(`parameters.${name}.value must be a ${typeof fallback}`);
    }
    return [name, { type: known, value: (start as boolean | number | undefined) ?? fallback }];
  });
  return Object.fromEntries(entries);
}

function readLayers(value: unknown, parameters: AnimGraph['parameters']): AnimLayer[] {
  if (!Array.isArray(value)) throw new Error('layers must be a list');
  const names: string[] = [];
  return value.map((raw: unknown, i) => {
    const where = `layers[${i}]`;
    if (!isRecord(raw)) throw new Error(`${where} must be an object`);
    const { name, weight = 1, mode = 'override', mask = [] } = raw;
    if (typeof name !== 'string') throw new Error(`${where}.name must be a string`);
    const problem = layerNameProblem(name, names);
    if (problem) throw new Error(`${where}: ${problem}`);
    names.push(name);
    if (typeof weight !== 'number' || !(weight >= 0 && weight <= 1)) {
      throw new Error(`${where}.weight must be a number from 0 to 1`);
    }
    if (!LAYER_MODES.includes(mode as AnimLayerMode)) {
      throw new Error(`${where}.mode must be one of ${LAYER_MODES.join(', ')}`);
    }
    if (!Array.isArray(mask) || !mask.every((item) => typeof item === 'string' && item !== '')) {
      throw new Error(`${where}.mask must be a list of names of objects`);
    }
    return {
      name,
      weight,
      mode: mode as AnimLayerMode,
      mask: mask as string[],
      ...readLayerStates(raw, parameters, `${where}.`),
    };
  });
}

/** @param at What messages have in front of a field, such as `layers[0].`. */
function readLayerStates(
  data: Record<string, unknown>,
  parameters: AnimGraph['parameters'],
  at: string,
): AnimStates {
  const states = readStates(data['states'] ?? [], parameters, at);
  const names = states.map((state) => state.name);
  const start = data['start'] ?? names[0] ?? null;
  if (start !== null && !names.includes(start as string)) {
    throw new Error(`${at}start must be the name of a state, not ${JSON.stringify(start)}`);
  }
  const anyPosition = data['anyPosition'] ?? EMPTY_ANIM_STATES.anyPosition;
  if (!isPoint(anyPosition)) throw new Error(`${at}anyPosition must be a list of two numbers`);
  return {
    start: start as string | null,
    states,
    transitions: readTransitions(data['transitions'] ?? [], names, parameters, at),
    anyPosition,
  };
}

function readStates(value: unknown, parameters: AnimGraph['parameters'], at: string): AnimState[] {
  if (!Array.isArray(value)) throw new Error(`${at}states must be a list`);
  const names: string[] = [];
  return value.map((raw: unknown, i) => {
    const where = `${at}states[${i}]`;
    if (!isRecord(raw)) throw new Error(`${where} must be an object`);
    const { name, clip = null, blend = null, speed = 1, loop = true } = raw;
    const { position = [i * 200, 0] } = raw;
    if (typeof name !== 'string') throw new Error(`${where}.name must be a string`);
    const problem = stateNameProblem(name, names);
    if (problem) throw new Error(`${where}: ${problem}`);
    names.push(name);
    if (!isClip(clip)) throw new Error(`${where}.clip must be the path of a clip, or null`);
    if (typeof speed !== 'number') throw new Error(`${where}.speed must be a number`);
    if (typeof loop !== 'boolean') throw new Error(`${where}.loop must be true or false`);
    if (!isPoint(position)) throw new Error(`${where}.position must be a list of two numbers`);
    const rest = { speed, loop, position };
    if (blend === null) return { name, clip, ...rest };
    return { name, clip: null, blend: readBlendTree(blend, parameters, `${where}.blend`), ...rest };
  });
}

function readBlendTree(
  raw: unknown,
  parameters: AnimGraph['parameters'],
  where: string,
): BlendTree {
  if (!isRecord(raw)) throw new Error(`${where} must be an object`);
  const { x = null, y = null, clips = [] } = raw;
  const readName = (axis: string, name: unknown): string | null => {
    if (name === null) return null;
    if (typeof name === 'string' && isNumeric(parameters[name]?.type)) return name;
    throw new Error(`${where}.${axis} must be the name of a number or integer parameter`);
  };
  if (!Array.isArray(clips)) throw new Error(`${where}.clips must be a list`);
  return {
    x: readName('x', x),
    y: readName('y', y),
    clips: clips.map((value: unknown, i) => readBlendClip(value, `${where}.clips[${i}]`)),
  };
}

function readBlendClip(raw: unknown, where: string): BlendClip {
  if (!isRecord(raw)) throw new Error(`${where} must be an object`);
  const { clip = null, x = 0, y = 0, speed = 1 } = raw;
  if (!isClip(clip)) throw new Error(`${where}.clip must be the path of a clip, or null`);
  if (typeof x !== 'number') throw new Error(`${where}.x must be a number`);
  if (typeof y !== 'number') throw new Error(`${where}.y must be a number`);
  if (typeof speed !== 'number' || !(speed > 0)) {
    throw new Error(`${where}.speed must be a number above 0`);
  }
  return { clip, x, y, speed };
}

function readTransitions(
  value: unknown,
  states: readonly string[],
  parameters: AnimGraph['parameters'],
  at: string,
): AnimTransition[] {
  if (!Array.isArray(value)) throw new Error(`${at}transitions must be a list`);
  return value.map((raw: unknown, i) => {
    const where = `${at}transitions[${i}]`;
    if (!isRecord(raw)) throw new Error(`${where} must be an object`);
    const { from, to, duration = 0, exitTime = null, conditions = [] } = raw;
    if (typeof from !== 'string' || (from !== ANY_STATE && !states.includes(from))) {
      throw new Error(`${where}.from must be the name of a state, or "${ANY_STATE}"`);
    }
    if (typeof to !== 'string' || !states.includes(to)) {
      throw new Error(`${where}.to must be the name of a state`);
    }
    if (!isTime(duration)) throw new Error(`${where}.duration must be a number of seconds`);
    if (exitTime !== null && !isTime(exitTime)) {
      throw new Error(`${where}.exitTime must be a number, or null`);
    }
    if (!Array.isArray(conditions)) throw new Error(`${where}.conditions must be a list`);
    return {
      from,
      to,
      duration,
      exitTime,
      conditions: conditions.map((condition: unknown, j) =>
        readCondition(condition, `${where}.conditions[${j}]`, parameters),
      ),
    };
  });
}

function readCondition(
  raw: unknown,
  where: string,
  parameters: AnimGraph['parameters'],
): AnimCondition {
  const { parameter, is = '==', value } = isRecord(raw) ? raw : {};
  const known = typeof parameter === 'string' ? parameters[parameter] : undefined;
  if (typeof parameter !== 'string' || !known) {
    throw new Error(`${where}.parameter must be the name of a parameter`);
  }
  // A trigger is either pulled or not, so there is nothing to compare it with.
  if (known.type === 'trigger') return { parameter, is: '==', value: true };
  if (!operatorsFor(known.type).includes(is as AnimOperator)) {
    throw new Error(`${where}.is must be one of ${operatorsFor(known.type).join(' ')}`);
  }
  const expected = typeof defaultParameterValue(known.type);
  if (typeof value !== expected) throw new Error(`${where}.value must be a ${expected}`);
  return { parameter, is: is as AnimOperator, value: value as boolean | number };
}

/** The comparisons that make sense for a type of parameter. */
export function operatorsFor(type: AnimParameterType): readonly AnimOperator[] {
  return isNumeric(type) ? OPERATORS : ['==', '!='];
}

export function animGraphToJson(graph: Readonly<AnimGraph>): string {
  const { parameters } = graph;
  const layers = graph.layers.map((layer) => {
    const { name, weight, mode, mask } = layer;
    return { name, weight, mode, mask, ...statesToData(layer, parameters) };
  });
  const data = {
    format: ANIM_GRAPH_FORMAT,
    version: ANIM_GRAPH_VERSION,
    parameters,
    ...statesToData(graph, parameters),
    ...(layers.length === 0 ? {} : { layers }),
  };
  return `${JSON.stringify(data, null, 2)}\n`;
}

function statesToData(
  { start, states, transitions, anyPosition }: Readonly<AnimStates>,
  parameters: AnimGraph['parameters'],
): object {
  return {
    ...(start === null ? {} : { start }),
    states: states.map(({ name, clip, blend, ...rest }) =>
      blend ? { name, blend: blendToData(blend), ...rest } : { name, clip, ...rest },
    ),
    transitions: transitions.map(({ conditions, ...transition }) => ({
      ...transition,
      conditions: conditions.map((condition) =>
        parameters[condition.parameter]?.type === 'trigger'
          ? { parameter: condition.parameter }
          : condition,
      ),
    })),
    anyPosition,
  };
}

/** Along one line, there is nothing to say about `y`. */
function blendToData({ x, y, clips }: BlendTree): object {
  if (y !== null) return { x, y, clips };
  return { x, clips: clips.map((item) => ({ clip: item.clip, x: item.x, speed: item.speed })) };
}

export function isAnimGraphPath(path: string): boolean {
  return path.endsWith(`.${ANIM_GRAPH_FILE_EXTENSION}`);
}

function isClip(value: unknown): value is string | null {
  return value === null || (typeof value === 'string' && value !== '');
}

function isPoint(value: unknown): value is [number, number] {
  return Array.isArray(value) && value.length === 2 && value.every((n) => typeof n === 'number');
}

function isTime(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}
