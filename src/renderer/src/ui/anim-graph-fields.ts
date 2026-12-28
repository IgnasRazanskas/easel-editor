import {
  operatorsFor,
  PARAMETER_TYPES,
  parameterNameProblem,
  stateNameProblem,
  type AnimCondition,
  type AnimGraph,
  type AnimOperator,
  type AnimParameter,
  type AnimParameterType,
  type AnimState,
  type AnimStates,
  type AnimTransition,
  type BlendClip,
  type BlendTree,
} from '../../../shared/anim-graph';
import {
  addBlendClip,
  blendState,
  changeBlend,
  changeParameter,
  changeState,
  changeTransition,
  newCondition,
  nodeName,
  numberParameters,
  raiseTransition,
  removeParameter,
  transitionsFrom,
  unblendState,
  type GraphNode,
} from '../core/anim-graph-edits';
import type { Editor } from '../core/editor';
import type { GraphSelection } from './anim-graph-canvas';
import { layerPanel } from './anim-graph-layers';
import {
  button,
  fixed,
  GRAPH,
  iconButton,
  nameInput,
  note,
  panel,
  row,
  showMenuBelow,
} from './anim-graph-parts';
import { assetField } from './asset-field';
import type { MenuEntry } from './context-menu';
import { h } from './dom';
import {
  checkbox,
  checkboxField,
  dropdown,
  fieldRow,
  groupField,
  numberField,
  numberInput,
  selectField,
  visibleIf,
  type Field,
  type Input,
} from './fields';

/** The window of a graph, as its fields see it. */
export interface GraphEditing {
  readonly editor: Editor;
  /** Where the file of the graph is, or null if none is open. */
  readonly path: string | null;
  /** The graph as it is now. */
  readonly graph: Readonly<AnimGraph>;
  /** The layer whose states are shown: 0 for the first one, which the graph itself is. */
  readonly layer: number;
  /** The states and transitions of that layer. */
  readonly states: Readonly<AnimStates>;
  /** Changes the graph, as one undo step. */
  edit(label: string, change: (graph: Readonly<AnimGraph>) => AnimGraph): void;
  /** Changes the {@link states}, as one undo step. */
  editStates(label: string, change: <T extends Readonly<AnimStates>>(states: T) => T): void;
  select(selection: GraphSelection): void;
  /** Shows the states of another layer, and its fields. */
  showLayer(layer: number): void;
  /** Adds a layer, and lets the user type its name. */
  addLayer(): void;
  /** Adds a parameter, and lets the user type its name. */
  addParameter(type: AnimParameterType): void;
  /** The states that a transition from a node can go to, as a menu that makes one. */
  connectEntries(node: GraphNode): MenuEntry[];
}

const TYPE_LABELS: Record<AnimParameterType, string> = {
  boolean: 'Boolean',
  number: 'Number',
  integer: 'Integer',
  trigger: 'Trigger',
};

const TYPE_HINTS: Record<AnimParameterType, string> = {
  boolean: 'true or false',
  number: 'with decimals',
  integer: 'whole',
  trigger: 'on until a transition uses it',
};

// Fields can be asked for a value once more while what they were made for is removed.
const NO_PARAMETER: Readonly<AnimParameter> = { type: 'boolean', value: false };
const NO_STATE: Readonly<AnimState> = {
  name: '',
  clip: null,
  speed: 1,
  loop: true,
  position: [0, 0],
};
const NO_TRANSITION: Readonly<AnimTransition> = {
  from: '',
  to: '',
  duration: 0,
  exitTime: null,
  conditions: [],
};

/** A clip that stands still would have no length to mix. */
const MIN_BLEND_SPEED = 0.01;
const NO_BLEND: Readonly<BlendTree> = { x: null, y: null, clips: [] };
const NO_BLEND_CLIP: Readonly<BlendClip> = { clip: null, x: 0, y: 0, speed: 1 };

// --- Parameters --------------------------------------------------------------------------------

/** Tells when {@link parametersPanel} has to be made again, rather than refreshed. */
export function parametersKey(graph: Readonly<AnimGraph>): string {
  return JSON.stringify(Object.values(graph.parameters).map(({ type }) => type));
}

/** The parameters of a graph: their names, their types and the values they start with. */
export function parametersPanel(editing: GraphEditing): Field {
  const rows = Object.keys(editing.graph.parameters).map((_, i) => parameterRow(editing, i));
  const add = button('Add Parameter', () => {
    const entries = PARAMETER_TYPES.map((type): MenuEntry => {
      const label = `${TYPE_LABELS[type]} (${TYPE_HINTS[type]})`;
      return { label, action: () => editing.addParameter(type) };
    });
    showMenuBelow(add, entries);
  });
  const hint = 'Values that scripts set, for the conditions of transitions and for blend trees.';
  return panel(() => 'Parameters', [...rows, fixed(add), note(hint)]);
}

function parameterRow(editing: GraphEditing, index: number): Field {
  const { history } = editing.editor;
  const label = (what: string): string => `Parameter ${index + 1} ${what}`;
  const entry = (): [string, Readonly<AnimParameter>] =>
    Object.entries(editing.graph.parameters)[index] ?? ['', NO_PARAMETER];
  const name = (): string => entry()[0];
  const change = (values: Parameters<typeof changeParameter>[2]): void =>
    editing.edit('Edit Parameter', (graph) => changeParameter(graph, name(), values));

  const { type } = entry()[1];
  const parts: Input<HTMLElement>[] = [
    nameInput(
      label('Name'),
      name,
      (typed) => parameterNameProblem(typed, Object.keys(editing.graph.parameters)),
      (typed) => change({ name: typed }),
    ),
    dropdown(
      label('Type'),
      PARAMETER_TYPES.map((value) => ({ value, label: TYPE_LABELS[value] })),
      GRAPH,
      () => entry()[1].type,
      (_, value) => change({ type: value as AnimParameterType }),
      history,
    ),
  ];
  const value = (): boolean | number => entry()[1].value;
  if (type === 'boolean') {
    const set = (_: null, isOn: boolean): void => change({ value: isOn });
    parts.push(checkbox(label('Value'), GRAPH, () => value() === true, set, history));
  } else if (type !== 'trigger') {
    const set = (_: null, number: number): void => change({ value: number });
    parts.push(numberInput(label('Value'), GRAPH, () => Number(value()), set, history));
  } else {
    parts.push({ input: h('span'), refresh: () => undefined });
  }
  const remove = iconButton('minus', `Remove Parameter ${index + 1}`, () =>
    editing.edit('Remove Parameter', (graph) => removeParameter(graph, name())),
  );
  return row('graph-parameter', parts, remove);
}

// --- What is selected --------------------------------------------------------------------------

/** Tells when {@link selectionPanel} has to be made again, rather than refreshed. */
export function selectionKey(
  { editor, graph, layer, states }: GraphEditing,
  selection: GraphSelection,
): string {
  if (selection?.kind === 'node') {
    const { length } = transitionsFrom(states, nodeName(states, selection.node));
    const { blend } = states.states[selection.node === 'any' ? -1 : selection.node] ?? NO_STATE;
    const mix = blend && [blend.clips.length, blend.y !== null, numberParameters(graph)];
    const clips = editor.library.pathsOfType('animation');
    return JSON.stringify([layer, selection, length, mix, clips]);
  }
  if (!selection) return JSON.stringify([layer, graph.layers[layer - 1]?.mask.length]);
  const { conditions } = states.transitions[selection.index] ?? NO_TRANSITION;
  const parameters = Object.entries(graph.parameters).map(([name, { type }]) => [name, type]);
  return JSON.stringify([layer, selection, conditions.map((c) => c.parameter), parameters]);
}

/** The fields of the selected state or transition, or else of the layer. */
export function selectionPanel(editing: GraphEditing, selection: GraphSelection): Field {
  if (selection?.kind === 'transition') return transitionPanel(editing, selection.index);
  if (selection?.node === 'any') return anyPanel(editing);
  if (selection) return statePanel(editing, selection.node);
  if (editing.layer > 0) return layerPanel(editing);
  const hints = [
    'Right-click the empty space to add a state, and choose the clip that it plays.',
    'Drag the dot of a state to another one to make a transition, then give it conditions.',
    'Drag the empty space to move the view, and scroll to zoom.',
  ];
  return panel(() => 'Nothing selected', hints.map(note));
}

function statePanel(editing: GraphEditing, index: number): Field {
  const { editor } = editing;
  const state = (): Readonly<AnimState> => editing.states.states[index] ?? NO_STATE;
  const change = (values: Partial<AnimState>): void =>
    editing.editStates('Edit State', (states) => changeState(states, index, values));
  const name = nameInput(
    'Name',
    () => state().name,
    (typed) => {
      const names = editing.states.states.map((other) => other.name);
      return stateNameProblem(typed, names);
    },
    (typed) => change({ name: typed }),
  );
  const isStart = (): boolean => editing.states.start === state().name;
  const start = button('Start With This State', () =>
    editing.editStates('Set Start State', (states) => ({ ...states, start: state().name })),
  );
  const refreshStart = (): void => {
    start.disabled = isStart();
  };
  return panel(
    () => 'State',
    [
      { element: fieldRow('Name', name.input), refresh: name.refresh },
      selectField(
        'Plays',
        [
          { value: 'clip', label: 'One Clip' },
          { value: 'blend', label: 'Blend Tree' },
        ],
        GRAPH,
        () => (state().blend ? 'blend' : 'clip'),
        (_, plays) =>
          editing.editStates('Edit State', (states) =>
            plays === 'blend'
              ? blendState(states, index, numberParameters(editing.graph)[0] ?? null)
              : unblendState(states, index),
          ),
        editor.history,
      ),
      ...(state().blend
        ? blendFields(editing, index)
        : [
            assetField(
              'Clip',
              { paths: editor.library.pathsOfType('animation') },
              editor,
              GRAPH,
              () => state().clip,
              (_, clip) => change({ clip }),
            ),
          ]),
      numberField(
        'Speed',
        GRAPH,
        () => state().speed,
        (_, speed) => change({ speed }),
        editor.history,
        { min: 0 },
      ),
      checkboxField(
        'Loop',
        GRAPH,
        () => state().loop,
        (_, loop) => change({ loop }),
        editor.history,
      ),
      { element: start, refresh: refreshStart },
      transitionsField(editing, index),
    ],
  );
}

/** What a state blends its clips by, and the clips with the values at which only they play. */
function blendFields(editing: GraphEditing, index: number): Field[] {
  const { history, library } = editing.editor;
  const blend = (): Readonly<BlendTree> => editing.states.states[index]?.blend ?? NO_BLEND;
  const change = (compute: (blend: BlendTree) => Partial<BlendTree>): void =>
    editing.editStates('Edit Blend Tree', (states) => changeBlend(states, index, compute));
  const names = numberParameters(editing.graph);
  const axis = (label: string, key: 'x' | 'y'): Field =>
    selectField(
      label,
      ['', ...names].map((value) => ({ value, label: value || 'None' })),
      GRAPH,
      () => blend()[key] ?? '',
      (_, name) => change(() => ({ [key]: name || null })),
      history,
    );

  const paths = library.pathsOfType('animation');
  const hasY = blend().y !== null;
  const clips = blend().clips.map((_, i): Field => {
    const label = `Clip ${i + 1}`;
    const clip = (): Readonly<BlendClip> => blend().clips[i] ?? NO_BLEND_CLIP;
    const set = (values: Partial<BlendClip>): void =>
      change((before) => ({ clips: before.clips.with(i, { ...clip(), ...values }) }));
    const file = assetField(
      label,
      { paths },
      editing.editor,
      GRAPH,
      () => clip().clip,
      (_, path) => set({ clip: path }),
    );
    const number = (text: string, key: 'x' | 'y' | 'speed', min?: number): Input<HTMLElement> => {
      const { input, refresh, dragBy } = numberInput(
        `${label} ${text}`,
        GRAPH,
        () => clip()[key],
        (_, value) => set({ [key]: value }),
        history,
        { min },
      );
      const name = h('span', { text });
      dragBy(name);
      return { input: h('div', { class: 'graph-value' }, name, input), refresh };
    };
    const numbers = row(
      'graph-blend-clip',
      [
        number('X', 'x'),
        ...(hasY ? [number('Y', 'y')] : []),
        number('Speed', 'speed', MIN_BLEND_SPEED),
      ],
      iconButton('minus', `Remove ${label}`, () =>
        change((before) => ({ clips: before.clips.filter((__, j) => j !== i) })),
      ),
    );
    return {
      element: h('div', {}, file.element, numbers.element),
      refresh: () => {
        file.refresh();
        numbers.refresh();
      },
    };
  });
  const add = button('Add Clip', () =>
    editing.editStates('Add Clip', (states) => addBlendClip(states, index)),
  );
  const hint =
    names.length === 0
      ? 'Add a Number parameter first, on the left. It decides how much of each clip plays.'
      : 'X and Y are the values of the parameters at which only that clip plays.';
  return [
    axis('X Parameter', 'x'),
    axis('Y Parameter', 'y'),
    groupField('Clips', [...clips, fixed(add), note(hint)]),
  ];
}

function anyPanel(editing: GraphEditing): Field {
  const hint = 'Its transitions can be taken in every state, after those of the state itself.';
  return panel(() => 'Any State', [note(hint), transitionsField(editing, 'any')]);
}

/** The transitions from a node, in the order in which they are considered. */
function transitionsField(editing: GraphEditing, node: GraphNode): Field {
  const indices = (): number[] => transitionsFrom(editing.states, nodeName(editing.states, node));
  const rows = indices().map((_, rank): Field => {
    const index = (): number => indices()[rank] ?? -1;
    const name = h('span');
    const detail = h('span', { class: 'graph-link-detail' });
    const link = h('button', { class: 'graph-link', attrs: { type: 'button' } }, name, detail);
    link.addEventListener('click', () => editing.select({ kind: 'transition', index: index() }));
    const raise = iconButton('caretUp', `Move Transition ${rank + 1} Up`, () =>
      editing.editStates('Reorder Transitions', (states) => raiseTransition(states, index())),
    );
    raise.title = 'Consider it before the one above';
    raise.disabled = rank === 0;
    const refresh = (): void => {
      const transition = editing.states.transitions[index()] ?? NO_TRANSITION;
      name.textContent = `→ ${transition.to}`;
      detail.textContent = whenTaken(editing.graph, transition);
    };
    return { element: h('div', { class: 'list-item' }, link, raise), refresh };
  });
  const add = button('Add Transition', () => showMenuBelow(add, editing.connectEntries(node)));
  return groupField('Transitions', [...rows, fixed(add)]);
}

function transitionPanel(editing: GraphEditing, index: number): Field {
  const { history } = editing.editor;
  const transition = (): Readonly<AnimTransition> =>
    editing.states.transitions[index] ?? NO_TRANSITION;
  const change = (values: Partial<AnimTransition>): void =>
    editing.editStates('Edit Transition', (states) => changeTransition(states, index, values));

  const duration = numberField(
    'Duration',
    GRAPH,
    () => transition().duration,
    (_, seconds) => change({ duration: seconds }),
    history,
    { min: 0 },
  );
  duration.element.title = 'How long the two clips are blended, in seconds';
  const doesWait = (): boolean => transition().exitTime !== null; // also at 0, while it is typed
  const waits = checkboxField(
    'Wait for Clip',
    GRAPH,
    doesWait,
    (_, isOn) => change({ exitTime: isOn ? 1 : null }),
    history,
  );
  waits.element.title = 'Only go on once enough of the clip has played';
  const exitTime = visibleIf(
    doesWait,
    numberField(
      'Exit Time',
      GRAPH,
      () => transition().exitTime ?? 0,
      (_, time) => change({ exitTime: time }),
      history,
      { min: 0 },
    ),
  );
  exitTime.element.title = 'How much of the clip has to be played: 1 is all of it, 0.5 is half';

  const add = button('Add Condition', () => {
    const [first] = Object.entries(editing.graph.parameters);
    if (!first) return;
    const condition = newCondition(first[0], first[1].type);
    change({ conditions: [...transition().conditions, condition] });
  });
  add.disabled = Object.keys(editing.graph.parameters).length === 0;
  add.title = add.disabled ? 'Add a parameter first, on the left' : '';
  const hint = h('div', { class: 'graph-note' });
  const refreshHint = (): void => {
    const { conditions, exitTime: time } = transition();
    if (time && conditions.length > 0) {
      hint.textContent = 'The conditions are only looked at when the clip gets to the exit time.';
    } else {
      hint.textContent = 'Without a condition, and without waiting, it is taken at once.';
    }
    hint.hidden = conditions.length > 0 ? !time : Boolean(time);
  };
  return panel(
    () => `${transition().from} → ${transition().to}`,
    [
      duration,
      waits,
      exitTime,
      groupField('Conditions', [
        ...transition().conditions.map((_, i) => conditionRow(editing, index, i)),
        fixed(add),
      ]),
      { element: hint, refresh: refreshHint },
    ],
  );
}

function conditionRow(editing: GraphEditing, transition: number, index: number): Field {
  const { history } = editing.editor;
  const label = (what: string): string => `Condition ${index + 1} ${what}`;
  const all = (): readonly AnimCondition[] =>
    editing.states.transitions[transition]?.conditions ?? [];
  const condition = (): AnimCondition => all()[index] ?? newCondition('', 'boolean');
  const typeOf = (name: string): AnimParameterType =>
    (editing.graph.parameters[name] ?? NO_PARAMETER).type;
  const set = (conditions: AnimCondition[]): void =>
    editing.editStates('Edit Conditions', (states) =>
      changeTransition(states, transition, { conditions }),
    );
  const change = (values: Partial<AnimCondition>): void =>
    set(all().with(index, { ...condition(), ...values }));

  const type = typeOf(condition().parameter);
  const parts: Input<HTMLElement>[] = [
    dropdown(
      label('Parameter'),
      Object.keys(editing.graph.parameters).map((name) => ({ value: name, label: name })),
      GRAPH,
      () => condition().parameter,
      (_, name) => change(newCondition(name, typeOf(name))),
      history,
    ),
  ];
  if (type === 'trigger') {
    const text = h('span', { class: 'graph-condition-trigger', text: 'is triggered' });
    parts.push({ input: text, refresh: () => undefined });
  } else {
    parts.push(
      dropdown(
        label('Comparison'),
        operatorsFor(type).map((value) => ({ value, label: value })),
        GRAPH,
        () => condition().is,
        (_, is) => change({ is: is as AnimOperator }),
        history,
      ),
    );
  }
  if (type === 'boolean') {
    const options = ['true', 'false'].map((value) => ({ value, label: value }));
    const choose = (_: null, value: string): void => change({ value: value === 'true' });
    const get = (): string => String(condition().value);
    parts.push(dropdown(label('Value'), options, GRAPH, get, choose, history));
  } else if (type !== 'trigger') {
    const enter = (_: null, value: number): void =>
      change({ value: type === 'integer' ? Math.round(value) : value });
    const get = (): number => Number(condition().value);
    parts.push(numberInput(label('Value'), GRAPH, get, enter, history));
  }
  const remove = iconButton('minus', `Remove Condition ${index + 1}`, () =>
    set(all().filter((_, i) => i !== index)),
  );
  return row('graph-condition', parts, remove);
}

/** `if moving == true and jump`: what it takes for a transition to happen. */
export function whenTaken(
  { parameters }: Readonly<AnimGraph>,
  { exitTime, conditions }: Readonly<AnimTransition>,
): string {
  const terms = conditions.map(({ parameter, is, value }) =>
    parameters[parameter]?.type === 'trigger' ? parameter : `${parameter} ${is} ${value}`,
  );
  const parts = [
    ...(exitTime ? [`after ${Math.round(exitTime * 100)}% of the clip`] : []),
    ...(terms.length > 0 ? [`if ${terms.join(' and ')}`] : []),
  ];
  return parts.join(' ') || 'at once';
}
