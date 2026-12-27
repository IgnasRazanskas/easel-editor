import { describe, expect, it } from 'vitest';
import {
  animGraphToJson,
  clipsOf,
  EMPTY_ANIM_GRAPH,
  isAnimGraphPath,
  parseAnimGraph,
  stateNameProblem,
  type AnimGraph,
  type AnimLayer,
  type AnimState,
} from './anim-graph';

const graph: AnimGraph = {
  parameters: {
    moving: { type: 'boolean', value: false },
    speed: { type: 'number', value: 1.5 },
    jump: { type: 'trigger', value: false },
  },
  start: 'Idle',
  states: [
    { name: 'Idle', clip: 'a/Idle.anim.glb', speed: 1, loop: true, position: [0, 0] },
    { name: 'Jump', clip: null, speed: 2, loop: false, position: [200, 50] },
  ],
  transitions: [
    {
      from: 'Any',
      to: 'Jump',
      duration: 0.1,
      exitTime: null,
      conditions: [{ parameter: 'jump', is: '==', value: true }],
    },
    {
      from: 'Jump',
      to: 'Idle',
      duration: 0.2,
      exitTime: 1,
      conditions: [
        { parameter: 'moving', is: '==', value: false },
        { parameter: 'speed', is: '<', value: 3 },
      ],
    },
  ],
  anyPosition: [100, -80],
  layers: [],
};

const move: AnimState = {
  name: 'Move',
  clip: null,
  blend: {
    x: 'speed',
    y: null,
    clips: [
      { clip: 'a/Walk.anim.glb', x: 1, y: 0, speed: 1 },
      { clip: null, x: 4, y: 0, speed: 2 },
    ],
  },
  ...{ speed: 1, loop: true, position: [0, 100] },
};

const file = (fields: object): string =>
  JSON.stringify({ format: 'easel-anim-graph', version: 1, ...fields });

describe('animation graph files', () => {
  it('round-trip', () => {
    const text = animGraphToJson(graph);
    expect(parseAnimGraph(text)).toEqual(graph);
    // There is nothing to compare a trigger with.
    expect(JSON.parse(text)).toMatchObject({
      transitions: [{ conditions: [{ parameter: 'jump' }] }, {}],
    });
    expect(parseAnimGraph(animGraphToJson(EMPTY_ANIM_GRAPH))).toEqual(EMPTY_ANIM_GRAPH);
  });

  it('keep layers and blend trees', () => {
    const { start, states, transitions, anyPosition } = graph;
    const arms: AnimLayer = {
      ...{ name: 'Arms', weight: 0.5, mode: 'additive', mask: ['Spine'] },
      ...{ start, states, transitions, anyPosition },
    };
    const mixed: AnimGraph = { ...graph, states: [...graph.states, move], layers: [arms] };
    const text = animGraphToJson(mixed);
    expect(parseAnimGraph(text)).toEqual(mixed);
    expect(clipsOf(mixed.states)).toEqual(['a/Idle.anim.glb', 'a/Walk.anim.glb']);
    // A graph of one layer, and a tree along one line, say nothing about more.
    expect(animGraphToJson(graph)).not.toContain('layers');
    expect(text).not.toContain('"y"');

    const layers = parseAnimGraph(file({ layers: [{ name: 'Arms' }] })).layers;
    const defaults = { weight: 1, mode: 'override', mask: [], start: null, states: [] };
    expect(layers).toMatchObject([{ name: 'Arms', ...defaults }]);
  });

  it('can leave out what has a default', () => {
    const text = file({
      parameters: { moving: { type: 'boolean' } },
      states: [{ name: 'Idle' }, { name: 'Walk', clip: 'Walk.anim.glb' }],
      transitions: [{ from: 'Idle', to: 'Walk' }],
    });
    expect(parseAnimGraph(text)).toEqual({
      parameters: { moving: { type: 'boolean', value: false } },
      start: 'Idle',
      states: [
        { name: 'Idle', clip: null, speed: 1, loop: true, position: [0, 0] },
        { name: 'Walk', clip: 'Walk.anim.glb', speed: 1, loop: true, position: [200, 0] },
      ],
      transitions: [{ from: 'Idle', to: 'Walk', duration: 0, exitTime: null, conditions: [] }],
      anyPosition: [0, -100],
      layers: [],
    });
  });

  it('say what is wrong with them', () => {
    const states = [{ name: 'Idle' }];
    const broken: [object, RegExp][] = [
      [{ format: 'x' }, /Not an Easel animation graph/],
      [{ version: 9 }, /version 9/],
      [{ states: [{ name: 'Any' }] }, /cannot be named Any/],
      [{ states: [{ name: 'A' }, { name: 'A' }] }, /already is a state named A/],
      [{ states, start: 'Run' }, /start must be the name of a state/],
      [{ states, transitions: [{ from: 'Idle', to: 'Run' }] }, /transitions\[0\]\.to/],
      [{ anyPosition: [1] }, /anyPosition must be/],
      [{ parameters: { a: { type: 'vec3' } } }, /parameters\.a\.type/],
      [{ parameters: { a: { type: 'number', value: true } } }, /must be a number/],
      [
        { states, transitions: [{ from: 'Any', to: 'Idle', conditions: [{ parameter: 'b' }] }] },
        /conditions\[0\]\.parameter/,
      ],
      [{ layers: [{ name: 'Base' }] }, /Only the first layer is named Base/],
      [{ layers: [{ name: 'Arms', weight: 2 }] }, /layers\[0\]\.weight must be .* 0 to 1/],
      [{ layers: [{ name: 'Arms', mode: 'add' }] }, /layers\[0\]\.mode must be one of/],
      [{ layers: [{ name: 'Arms', mask: 'Arm' }] }, /layers\[0\]\.mask must be a list/],
      [{ layers: [{ name: 'Arms', states, start: 'Run' }] }, /layers\[0\]\.start must be/],
      [{ states: [{ name: 'Move', blend: { x: 'speed' } }] }, /states\[0\]\.blend\.x must be/],
      [{ states: [{ name: 'Move', blend: { clips: [{ speed: 0 }] } }] }, /speed .* above 0/],
    ];
    for (const [fields, message] of broken) {
      expect(() => parseAnimGraph(file(fields))).toThrow(message);
    }
  });

  it('only compare booleans for being equal', () => {
    const fields = (is: string): object => ({
      parameters: { moving: { type: 'boolean' } },
      states: [{ name: 'Idle' }],
      transitions: [
        { from: 'Any', to: 'Idle', conditions: [{ parameter: 'moving', is, value: true }] },
      ],
    });
    expect(() => parseAnimGraph(file(fields('>')))).toThrow(/must be one of == !=/);
    expect(parseAnimGraph(file(fields('!='))).transitions[0]?.conditions[0]?.is).toBe('!=');
  });

  it('have names for their states that the engine does not use', () => {
    expect(stateNameProblem('Walk', ['Idle'])).toBeNull();
    expect(stateNameProblem('Idle', ['Idle'])).toMatch(/already/);
    expect(stateNameProblem('START', [])).toMatch(/cannot/);
    expect(stateNameProblem('Idle.001', [])).toMatch(/dot/);
    expect(stateNameProblem(' ', [])).toMatch(/needs a name/);
    expect(isAnimGraphPath('a/Robot.animgraph.json')).toBe(true);
  });
});
