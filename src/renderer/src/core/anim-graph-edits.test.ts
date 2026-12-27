import { describe, expect, it } from 'vitest';
import {
  animGraphToJson,
  EMPTY_ANIM_GRAPH,
  parseAnimGraph,
  type AnimGraph,
} from '../../../shared/anim-graph';
import {
  addBlendClip,
  addLayer,
  addParameter,
  addState,
  addTransition,
  blendState,
  changeLayer,
  changeParameter,
  changeState,
  changeStates,
  changeTransition,
  moveNode,
  newCondition,
  raiseLayer,
  raiseTransition,
  removeLayer,
  removeParameter,
  removeState,
  removeTransition,
  statesOf,
  transitionsFrom,
  unblendState,
} from './anim-graph-edits';

/** Idle ⇄ Walk while `moving`, and Jump from every state. */
function robot(): AnimGraph {
  let graph: AnimGraph = { ...EMPTY_ANIM_GRAPH };
  for (const name of ['Idle', 'Walk', 'Jump']) graph = addState(graph, { name });
  graph = addParameter(graph, 'boolean');
  graph = changeParameter(graph, 'parameter', { name: 'moving' });
  graph = addTransition(graph, 'Idle', 'Walk');
  graph = changeTransition(graph, 0, { conditions: [newCondition('moving', 'boolean')] });
  graph = addTransition(graph, 'Walk', 'Idle');
  graph = addTransition(graph, 'Any', 'Jump');
  return addTransition(graph, 'Idle', 'Jump');
}

const arrows = ({ transitions }: AnimGraph): string[] =>
  transitions.map(({ from, to }) => `${from} > ${to}`);

describe('edits of animation graphs', () => {
  it('make graphs that can be read again', () => {
    expect(parseAnimGraph(animGraphToJson(robot()))).toEqual(robot());
    expect(robot()).toMatchObject({ start: 'Idle', parameters: { moving: { type: 'boolean' } } });
    expect(robot().transitions[0]).toEqual({
      from: 'Idle',
      to: 'Walk',
      duration: 0.2,
      exitTime: null,
      conditions: [{ parameter: 'moving', is: '==', value: true }],
    });
  });

  it('give new states a name that is possible', () => {
    const names = ['Run.001', 'Idle', 'START', undefined, undefined].reduce(
      (graph, name) => addState(graph, { name }),
      robot(),
    );
    const added = names.states.slice(3).map((state) => state.name);
    expect(added).toEqual(['Run_001', 'Idle (1)', 'START (1)', 'New State', 'New State (1)']);
  });

  it('follow a state that is renamed, and forget one that is removed', () => {
    const renamed = changeState(robot(), 0, { name: 'Rest', speed: 2 });
    expect(renamed).toMatchObject({ start: 'Rest', states: [{ name: 'Rest', speed: 2 }, {}, {}] });
    expect(arrows(renamed)).toEqual(['Rest > Walk', 'Walk > Rest', 'Any > Jump', 'Rest > Jump']);

    const removed = removeState(robot(), 0);
    expect(removed.start).toBe('Walk');
    expect(arrows(removed)).toEqual(['Any > Jump']);
    const empty = removeState(removeState(removed, 0), 0);
    expect(empty).toMatchObject({ start: null, states: [], transitions: [] });
  });

  it('move states and the node for all of them', () => {
    expect(moveNode(robot(), 1, [30, 40]).states[1]?.position).toEqual([30, 40]);
    expect(moveNode(robot(), 'any', [5, 6]).anyPosition).toEqual([5, 6]);
  });

  it('change the order of the transitions from one state', () => {
    const graph = robot();
    expect(transitionsFrom(graph, 'Idle')).toEqual([0, 3]);
    const raised = ['Idle > Jump', 'Walk > Idle', 'Any > Jump', 'Idle > Walk'];
    expect(arrows(raiseTransition(graph, 3))).toEqual(raised);
    expect(raiseTransition(graph, 0)).toBe(graph);
    const left = ['Idle > Walk', 'Any > Jump', 'Idle > Jump'];
    expect(arrows(removeTransition(graph, 1))).toEqual(left);
  });

  it('let conditions follow their parameter', () => {
    const conditions = (graph: AnimGraph): unknown => graph.transitions[0]?.conditions;
    const renamed = changeParameter(robot(), 'moving', { name: 'isMoving', value: true });
    expect(renamed.parameters).toEqual({ isMoving: { type: 'boolean', value: true } });
    expect(conditions(renamed)).toEqual([{ parameter: 'isMoving', is: '==', value: true }]);

    const number = changeParameter(robot(), 'moving', { type: 'number' });
    expect(number.parameters).toEqual({ moving: { type: 'number', value: 0 } });
    expect(conditions(number)).toEqual([{ parameter: 'moving', is: '>', value: 0 }]);

    const compared = changeTransition(changeParameter(number, 'moving', { value: 1.4 }), 0, {
      conditions: [{ parameter: 'moving', is: '<=', value: 2.6 }],
    });
    const integer = changeParameter(compared, 'moving', { type: 'integer' });
    expect(integer.parameters).toEqual({ moving: { type: 'integer', value: 1 } });
    expect(conditions(integer)).toEqual([{ parameter: 'moving', is: '<=', value: 3 }]);

    expect(removeParameter(robot(), 'moving').parameters).toEqual({});
    expect(conditions(removeParameter(robot(), 'moving'))).toEqual([]);
  });

  it('blend the clips of a state, by a parameter that is followed', () => {
    let graph = changeParameter(robot(), 'moving', { name: 'speed', type: 'number' });
    graph = blendState(changeState(graph, 1, { clip: 'Walk.anim.glb' }), 1, 'speed');
    graph = addBlendClip(addBlendClip(graph, 1), 1);
    const [walk, ...others] = [
      { clip: 'Walk.anim.glb', x: 0, y: 0, speed: 1 },
      { clip: null, x: 1, y: 0, speed: 1 },
      { clip: null, x: 2, y: 0, speed: 1 },
    ];
    expect(graph.states[1]).toMatchObject({
      clip: null,
      blend: { x: 'speed', y: null, clips: [walk, ...others] },
    });
    expect(parseAnimGraph(animGraphToJson(graph))).toEqual(graph);

    const axisOf = ({ states }: AnimGraph): unknown => states[1]?.blend?.x;
    expect(axisOf(changeParameter(graph, 'speed', { name: 'pace', type: 'integer' }))).toBe('pace');
    expect(axisOf(changeParameter(graph, 'speed', { type: 'boolean' }))).toBeNull();
    expect(axisOf(removeParameter(graph, 'speed'))).toBeNull();

    const single = unblendState(graph, 1).states[1];
    expect(single).toEqual({ ...robot().states[1], clip: 'Walk.anim.glb' });
  });

  it('change layers without the states of the others', () => {
    let graph = addLayer(addLayer(robot()));
    expect(graph.layers.map(({ name }) => name)).toEqual(['New Layer', 'New Layer (1)']);
    graph = changeLayer(graph, 2, { name: 'Arms', mask: ['Spine'] });
    graph = changeStates(graph, 2, (states) => addState(states, { name: 'Wave' }));
    graph = changeStates(graph, 2, (states) => addTransition(states, 'Nothing', 'Wave'));
    const conditions = [newCondition('moving', 'boolean')];
    graph = changeStates(graph, 2, (states) => changeTransition(states, 0, { conditions }));
    expect(statesOf(graph, 0).states).toEqual(robot().states);
    expect(statesOf(graph, 2).states.map(({ name }) => name)).toEqual(['Nothing', 'Wave']);
    expect(parseAnimGraph(animGraphToJson(graph))).toEqual(graph);

    // Parameters belong to all layers.
    const renamed = changeParameter(graph, 'moving', { name: 'isMoving' });
    expect(renamed.layers[1]?.transitions[0]?.conditions[0]?.parameter).toBe('isMoving');

    const raised = raiseLayer(graph, 1);
    expect(raised.layers.map(({ name }) => name)).toEqual(['Arms', 'New Layer']);
    expect(raiseLayer(raised, 2)).toBe(raised);
    expect(removeLayer(raised, 1).layers.map(({ name }) => name)).toEqual(['New Layer']);
  });
});
