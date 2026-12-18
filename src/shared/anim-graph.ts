import { isRecord } from './records';

/** Animation state graphs are saved as `Name.animgraph.json`. */
export const ANIM_GRAPH_FILE_EXTENSION = 'animgraph.json';

const ANIM_GRAPH_FORMAT = 'easel-anim-graph';
const ANIM_GRAPH_VERSION = 1;

/** What `from` of a transition is to go from every state. No state can have this name. */
export const ANY_STATE = 'Any';

/** Names that the engine uses for states of its own, and the one above. */
export const RESERVED_STATE_NAMES: readonly string[] = [ANY_STATE, 'ANY', 'START', 'END'];

export const PARAMETER_TYPES = ['boolean', 'number', 'integer', 'trigger'] as const;
export const OPERATORS = ['==', '!=', '>', '>=', '<', '<='] as const;

export type AnimParameterType = (typeof PARAMETER_TYPES)[number];
export type AnimOperator = (typeof OPERATORS)[number];

/** A value that scripts set to decide which clip plays. A trigger is on until a transition uses it. */
export interface AnimParameter {
  type: AnimParameterType;
  /** The value at the start. */
  value: boolean | number;
}

/** Plays one clip. */
export interface AnimState {
  name: string;
  /** Path of a clip below `public`. Null keeps the pose of the model. */
  clip: string | null;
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
export interface AnimGraph {
  parameters: Record<string, AnimParameter>;
  /** The state to begin with. Null only if there are no states. */
  start: string | null;
  states: AnimState[];
  transitions: AnimTransition[];
  /** Where {@link ANY_STATE} is in the editor of the graph. */
  anyPosition: [number, number];
}

export const EMPTY_ANIM_GRAPH: Readonly<AnimGraph> = {
  parameters: {},
  start: null,
  states: [],
  transitions: [],
  anyPosition: [0, -100], // above the first state
};

export function defaultParameterValue(type: AnimParameterType): boolean | number {
  return type === 'boolean' || type === 'trigger' ? false : 0;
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
  const states = readStates(data['states'] ?? []);
  const names = states.map((state) => state.name);
  const start = data['start'] ?? names[0] ?? null;
  if (start !== null && !names.includes(start as string)) {
    throw new Error(`start must be the name of a state, not ${JSON.stringify(start)}`);
  }
  const anyPosition = data['anyPosition'] ?? EMPTY_ANIM_GRAPH.anyPosition;
  if (!isPoint(anyPosition)) throw new Error('anyPosition must be a list of two numbers');
  return {
    parameters,
    start: start as string | null,
    states,
    transitions: readTransitions(data['transitions'] ?? [], names, parameters),
    anyPosition,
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

function readStates(value: unknown): AnimState[] {
  if (!Array.isArray(value)) throw new Error('states must be a list');
  const names: string[] = [];
  return value.map((raw: unknown, i) => {
    const where = `states[${i}]`;
    if (!isRecord(raw)) throw new Error(`${where} must be an object`);
    const { name, clip = null, speed = 1, loop = true, position = [i * 200, 0] } = raw;
    if (typeof name !== 'string') throw new Error(`${where}.name must be a string`);
    const problem = stateNameProblem(name, names);
    if (problem) throw new Error(`${where}: ${problem}`);
    names.push(name);
    if (clip !== null && (typeof clip !== 'string' || clip === '')) {
      throw new Error(`${where}.clip must be the path of a clip, or null`);
    }
    if (typeof speed !== 'number') throw new Error(`${where}.speed must be a number`);
    if (typeof loop !== 'boolean') throw new Error(`${where}.loop must be true or false`);
    if (!isPoint(position)) throw new Error(`${where}.position must be a list of two numbers`);
    return { name, clip, speed, loop, position };
  });
}

function readTransitions(
  value: unknown,
  states: readonly string[],
  parameters: AnimGraph['parameters'],
): AnimTransition[] {
  if (!Array.isArray(value)) throw new Error('transitions must be a list');
  return value.map((raw: unknown, i) => {
    const where = `transitions[${i}]`;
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
  return type === 'boolean' || type === 'trigger' ? ['==', '!='] : OPERATORS;
}

export function animGraphToJson(graph: Readonly<AnimGraph>): string {
  const transitions = graph.transitions.map(({ conditions, ...transition }) => ({
    ...transition,
    conditions: conditions.map((condition) =>
      graph.parameters[condition.parameter]?.type === 'trigger'
        ? { parameter: condition.parameter }
        : condition,
    ),
  }));
  const data = {
    format: ANIM_GRAPH_FORMAT,
    version: ANIM_GRAPH_VERSION,
    parameters: graph.parameters,
    ...(graph.start === null ? {} : { start: graph.start }),
    states: graph.states,
    transitions,
    anyPosition: graph.anyPosition,
  };
  return `${JSON.stringify(data, null, 2)}\n`;
}

export function isAnimGraphPath(path: string): boolean {
  return path.endsWith(`.${ANIM_GRAPH_FILE_EXTENSION}`);
}

function isPoint(value: unknown): value is [number, number] {
  return Array.isArray(value) && value.length === 2 && value.every((n) => typeof n === 'number');
}

function isTime(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}
