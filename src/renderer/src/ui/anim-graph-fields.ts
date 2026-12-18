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
  type AnimTransition,
} from '../../../shared/anim-graph';
import {
  changeParameter,
  changeState,
  changeTransition,
  newCondition,
  nodeName,
  raiseTransition,
  removeParameter,
  transitionsFrom,
  type GraphNode,
} from '../core/anim-graph-edits';
import type { Editor } from '../core/editor';
import type { GraphSelection } from './anim-graph-canvas';
import { assetField } from './asset-field';
import { showContextMenu, type MenuEntry } from './context-menu';
import { h } from './dom';
import {
  checkbox,
  checkboxField,
  dropdown,
  fieldRow,
  groupField,
  numberField,
  numberInput,
  visibleIf,
  type Field,
  type Input,
} from './fields';
import { icon, type IconName } from './icons';
import { showNotification } from './notifications';

/** The window of a graph, as its fields see it. */
export interface GraphEditing {
  readonly editor: Editor;
  /** The graph as it is now. */
  readonly graph: Readonly<AnimGraph>;
  /** Changes the graph, as one undo step. */
  edit(label: string, change: (graph: Readonly<AnimGraph>) => AnimGraph): void;
  select(selection: GraphSelection): void;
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

/** Fields edit a list of things. Here it is always the graph. */
const GRAPH = [null];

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
  const hint = h('div', {
    class: 'graph-note',
    text: 'Values that scripts set, and that transitions have conditions on.',
  });
  return panel(() => 'Parameters', [...rows, fixed(add), fixed(hint)]);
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
export function selectionKey({ editor, graph }: GraphEditing, selection: GraphSelection): string {
  if (selection?.kind === 'node') {
    const { length } = transitionsFrom(graph, nodeName(graph, selection.node));
    return JSON.stringify([selection, length, editor.library.pathsOfType('animation')]);
  }
  const { conditions } = graph.transitions[selection?.index ?? -1] ?? NO_TRANSITION;
  const parameters = Object.entries(graph.parameters).map(([name, { type }]) => [name, type]);
  return JSON.stringify([selection, conditions.map((c) => c.parameter), parameters]);
}

/** The fields of the selected state or transition. */
export function selectionPanel(editing: GraphEditing, selection: GraphSelection): Field {
  if (selection?.kind === 'transition') return transitionPanel(editing, selection.index);
  if (selection?.node === 'any') return anyPanel(editing);
  if (selection) return statePanel(editing, selection.node);
  const hints = [
    'Right-click the empty space to add a state, and choose the clip that it plays.',
    'Drag the dot of a state to another one to make a transition, then give it conditions.',
    'Drag the empty space to move the view, and scroll to zoom.',
  ];
  return panel(
    () => 'Nothing selected',
    hints.map((text) => fixed(h('div', { class: 'graph-note', text }))),
  );
}

function statePanel(editing: GraphEditing, index: number): Field {
  const { editor } = editing;
  const state = (): Readonly<AnimState> => editing.graph.states[index] ?? NO_STATE;
  const change = (values: Partial<AnimState>): void =>
    editing.edit('Edit State', (graph) => changeState(graph, index, values));
  const name = nameInput(
    'Name',
    () => state().name,
    (typed) => {
      const names = editing.graph.states.map((other) => other.name);
      return stateNameProblem(typed, names);
    },
    (typed) => change({ name: typed }),
  );
  const isStart = (): boolean => editing.graph.start === state().name;
  const start = button('Start With This State', () =>
    editing.edit('Set Start State', (graph) => ({ ...graph, start: state().name })),
  );
  const refreshStart = (): void => {
    start.disabled = isStart();
  };
  return panel(
    () => 'State',
    [
      { element: fieldRow('Name', name.input), refresh: name.refresh },
      assetField(
        'Clip',
        { paths: editor.library.pathsOfType('animation') },
        editor,
        GRAPH,
        () => state().clip,
        (_, clip) => change({ clip }),
      ),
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

function anyPanel(editing: GraphEditing): Field {
  const note = h('div', {
    class: 'graph-note',
    text: 'Its transitions can be taken in every state, after those of the state itself.',
  });
  return panel(() => 'Any State', [fixed(note), transitionsField(editing, 'any')]);
}

/** The transitions from a node, in the order in which they are considered. */
function transitionsField(editing: GraphEditing, node: GraphNode): Field {
  const indices = (): number[] => transitionsFrom(editing.graph, nodeName(editing.graph, node));
  const rows = indices().map((_, rank): Field => {
    const index = (): number => indices()[rank] ?? -1;
    const name = h('span');
    const detail = h('span', { class: 'graph-link-detail' });
    const link = h('button', { class: 'graph-link', attrs: { type: 'button' } }, name, detail);
    link.addEventListener('click', () => editing.select({ kind: 'transition', index: index() }));
    const raise = iconButton('caretUp', `Move Transition ${rank + 1} Up`, () =>
      editing.edit('Reorder Transitions', (graph) => raiseTransition(graph, index())),
    );
    raise.title = 'Consider it before the one above';
    raise.disabled = rank === 0;
    const refresh = (): void => {
      const transition = editing.graph.transitions[index()] ?? NO_TRANSITION;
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
    editing.graph.transitions[index] ?? NO_TRANSITION;
  const change = (values: Partial<AnimTransition>): void =>
    editing.edit('Edit Transition', (graph) => changeTransition(graph, index, values));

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
  const note = h('div', { class: 'graph-note' });
  const refreshNote = (): void => {
    const { conditions, exitTime: time } = transition();
    if (time && conditions.length > 0) {
      note.textContent = 'The conditions are only looked at when the clip gets to the exit time.';
    } else {
      note.textContent = 'Without a condition, and without waiting, it is taken at once.';
    }
    note.hidden = conditions.length > 0 ? !time : Boolean(time);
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
      { element: note, refresh: refreshNote },
    ],
  );
}

function conditionRow(editing: GraphEditing, transition: number, index: number): Field {
  const { history } = editing.editor;
  const label = (what: string): string => `Condition ${index + 1} ${what}`;
  const all = (): readonly AnimCondition[] =>
    editing.graph.transitions[transition]?.conditions ?? [];
  const condition = (): AnimCondition => all()[index] ?? newCondition('', 'boolean');
  const typeOf = (name: string): AnimParameterType =>
    (editing.graph.parameters[name] ?? NO_PARAMETER).type;
  const set = (conditions: AnimCondition[]): void =>
    editing.edit('Edit Conditions', (graph) => changeTransition(graph, transition, { conditions }));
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

// --- Parts of the panels -----------------------------------------------------------------------

/**
 * A text box for a name. The name changes once the box loses the focus, because what is there while
 * typing may not be possible. If it is not possible in the end, the user is told why.
 */
function nameInput(
  label: string,
  get: () => string,
  problemOf: (name: string) => string | null,
  set: (name: string) => void,
): Input {
  const input = h('input', {
    class: 'text-input',
    attrs: { type: 'text', spellcheck: 'false', 'aria-label': label },
  });
  const refresh = (): void => {
    if (document.activeElement !== input) input.value = get();
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') input.value = get();
    if (e.key === 'Escape' || e.key === 'Enter') input.blur();
  });
  input.addEventListener('blur', () => {
    const name = input.value.trim();
    if (name !== get()) {
      const problem = problemOf(name);
      if (problem === null) set(name);
      else showNotification(problem);
    }
    input.value = get();
  });
  refresh();
  return { input, refresh };
}

/** A heading above some fields. */
function panel(heading: () => string, fields: readonly Field[]): Field {
  const title = h('div', { class: 'graph-heading' });
  const body = h('div', { class: 'graph-fields' }, ...fields.map((field) => field.element));
  const refresh = (): void => {
    title.textContent = heading();
    for (const field of fields) field.refresh();
  };
  refresh();
  return { element: h('div', {}, title, body), refresh };
}

/** Inputs next to each other, and a button to remove what they edit. */
function row(
  className: string,
  parts: readonly Input<HTMLElement>[],
  remove: HTMLButtonElement,
): Field {
  const refresh = (): void => {
    for (const part of parts) part.refresh();
  };
  const inputs = parts.map((part) => part.input);
  return { element: h('div', { class: `graph-row ${className}` }, ...inputs, remove), refresh };
}

/** Something without a value, so there is nothing to refresh. */
function fixed(element: HTMLElement): Field {
  return { element, refresh: () => undefined };
}

function button(text: string, action: () => void): HTMLButtonElement {
  const element = h('button', { class: 'list-add', text, attrs: { type: 'button' } });
  element.addEventListener('click', action);
  return element;
}

function iconButton(name: IconName, label: string, action: () => void): HTMLButtonElement {
  const attrs = { type: 'button', 'aria-label': label };
  const element = h('button', { class: 'icon-button', title: label, attrs }, icon(name));
  element.addEventListener('click', action);
  return element;
}

function showMenuBelow(element: HTMLElement, entries: MenuEntry[]): void {
  const { left, bottom } = element.getBoundingClientRect();
  showContextMenu(left, bottom, entries);
}
