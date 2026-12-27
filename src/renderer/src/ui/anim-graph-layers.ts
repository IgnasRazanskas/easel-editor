import {
  BASE_LAYER,
  layerNameProblem,
  type AnimGraph,
  type AnimLayer,
  type AnimLayerMode,
} from '../../../shared/anim-graph';
import { changeLayer, raiseLayer, removeLayer } from '../core/anim-graph-edits';
import { animatedObjects, withDescendants, type AnimatedObject } from '../core/animated-objects';
import type { GraphEditing } from './anim-graph-fields';
import { button, fixed, GRAPH, iconButton, nameInput, note, panel, row } from './anim-graph-parts';
import { h } from './dom';
import { fieldRow, groupField, numberField, selectField, type Field } from './fields';
import { showSearchMenu, type SearchItem } from './search-menu';

const MODE_LABELS: Record<AnimLayerMode, string> = { override: 'Override', additive: 'Additive' };

const NO_LAYER: Readonly<AnimLayer> = {
  ...{ name: '', weight: 1, mode: 'override', mask: [] },
  ...{ start: null, states: [], transitions: [], anyPosition: [0, 0] },
};

/** Tells when {@link layersPanel} has to be made again, rather than refreshed. */
export function layersKey(graph: Readonly<AnimGraph>): string {
  return String(graph.layers.length);
}

/** The layers of a graph, to choose the one whose states are shown. */
export function layersPanel(editing: GraphEditing): Field {
  const rows = [null, ...editing.graph.layers].map((_, index): Field => {
    const name = h('span');
    const detail = h('span', { class: 'graph-link-detail' });
    const link = h('button', { class: 'graph-layer', attrs: { type: 'button' } }, name, detail);
    link.addEventListener('click', () => editing.showLayer(index));
    const refresh = (): void => {
      const layer = editing.graph.layers[index - 1];
      name.textContent = layer?.name ?? BASE_LAYER;
      detail.textContent = layer ? aboutLayer(layer) : '';
      link.setAttribute('aria-pressed', String(editing.layer === index));
    };
    return { element: h('div', { class: 'list-item' }, link), refresh };
  });
  const add = button('Add Layer', () => editing.addLayer());
  add.title = 'Plays states of its own at the same time, such as shooting while running';
  return panel(() => 'Layers', [...rows, fixed(add)]);
}

/** `Spine, additive, 50%`: what is special about a layer. */
function aboutLayer({ weight, mode, mask }: Readonly<AnimLayer>): string {
  const parts = [
    ...mask,
    ...(mode === 'additive' ? ['additive'] : []),
    ...(weight === 1 ? [] : [`${Math.round(weight * 100)}%`]),
  ];
  return parts.join(', ');
}

/** The fields of a layer above the first one. */
export function layerPanel(editing: GraphEditing): Field {
  const { layer: index, editor } = editing;
  const layer = (): Readonly<AnimLayer> => editing.graph.layers[index - 1] ?? NO_LAYER;
  const change = (values: Partial<AnimLayer>): void =>
    editing.edit('Edit Layer', (graph) => changeLayer(graph, index, values));
  const name = nameInput(
    'Name',
    () => layer().name,
    (typed) =>
      layerNameProblem(
        typed,
        editing.graph.layers.map((other) => other.name),
      ),
    (typed) => change({ name: typed }),
  );
  const weight = numberField(
    'Weight',
    GRAPH,
    () => layer().weight,
    (_, value) => change({ weight: value }),
    editor.history,
    { min: 0, max: 1, slider: true },
  );
  weight.element.title = 'How much of the layer is seen. Scripts can change it';
  const mode = selectField(
    'Blending',
    Object.entries(MODE_LABELS).map(([value, label]) => ({ value, label })),
    GRAPH,
    () => layer().mode,
    (_, value) => change({ mode: value as AnimLayerMode }),
    editor.history,
  );
  mode.element.title =
    'Override replaces what the layers before it do. Additive adds its movements to them';

  const move = (label: string, lower: () => number, to: number): Field => {
    const element = button(label, () => {
      editing.edit('Reorder Layers', (graph) => raiseLayer(graph, lower()));
      editing.showLayer(to);
    });
    return {
      element,
      refresh: () => (element.disabled = to < 1 || to > editing.graph.layers.length),
    };
  };
  const remove = button('Remove Layer', () => {
    editing.edit('Remove Layer', (graph) => removeLayer(graph, index));
    editing.showLayer(Math.min(index, editing.graph.layers.length));
  });
  const order = [
    move('Move Up', () => index - 1, index - 1),
    move('Move Down', () => index, index + 1),
  ];
  return panel(
    () => `Layer ${layer().name}`,
    [
      { element: fieldRow('Name', name.input), refresh: name.refresh },
      weight,
      mode,
      maskField(editing, layer, (mask) => change({ mask })),
      {
        element: h(
          'div',
          { class: 'graph-buttons' },
          ...order.map((field) => field.element),
          remove,
        ),
        refresh: () => order.forEach((field) => field.refresh()),
      },
      note('It plays on top of the layers before it. States without a clip let those through.'),
    ],
  );
}

/** The objects that a layer moves, by name, and a button that lists those of the model. */
function maskField(
  editing: GraphEditing,
  layer: () => Readonly<AnimLayer>,
  set: (mask: string[]) => void,
): Field {
  const mask = (): readonly string[] => layer().mask;
  const known = (): AnimatedObject[] =>
    animatedObjects(editing.editor, editing.path ?? '', editing.graph);
  const problemOf = (typed: string): string | null => {
    if (typed === '') return 'Type the name of an object, or its path such as Hip/Spine.';
    return mask().includes(typed) ? `${typed} is in the list already.` : null;
  };
  const objects = mask().length > 0 ? withDescendants(known()) : [];
  const rows = mask().map((_, i): Field => {
    const get = (): string => mask()[i] ?? '';
    const input = nameInput(`Object ${i + 1}`, get, problemOf, (typed) =>
      set(mask().with(i, typed)),
    );
    const refresh = (): void => {
      input.refresh();
      // Without a model that uses the graph, nobody can tell.
      const isMissing = objects.length > 0 && !objects.some(({ path }) => isIn(path, get()));
      input.input.classList.toggle('missing', isMissing);
      input.input.title = isMissing ? 'The model has no object with this name' : '';
    };
    const remove = iconButton('minus', `Remove Object ${i + 1}`, () =>
      set(mask().filter((_, j) => j !== i)),
    );
    return row('graph-mask', [{ input: input.input, refresh }], remove);
  });
  const add = button('Add Object', () => {
    const roots = known();
    const all = withDescendants(roots);
    const choose = ({ name, path }: AnimatedObject): void => {
      // The name is enough if it is the only one.
      const isUnique = all.filter((other) => other.name === name).length === 1;
      const chosen = isUnique ? name : path;
      if (!mask().includes(chosen)) set([...mask(), chosen]);
    };
    const itemOf = (object: AnimatedObject): SearchItem => ({
      label: object.name,
      folders: [],
      icon: 'gameObject',
      action: () => choose(object),
      ...(object.children.length > 0 ? { children: object.children.map(itemOf) } : {}),
    });
    const { left, bottom } = add.getBoundingClientRect();
    const empty = 'Choose this graph in the Anim component of a model first';
    showSearchMenu(left, bottom + 2, 'Add Object', roots.map(itemOf), empty);
  });
  add.title = 'Choose an object of the model. Everything in it is moved too';
  const everything = note(
    'It moves the whole model. Add an object to move only that and what is in it.',
  );
  const refresh = (): void => {
    everything.element.hidden = mask().length > 0;
  };
  refresh();
  return groupField('Only Move', [...rows, { element: everything.element, refresh }, fixed(add)]);
}

/** Whether a name or path of a mask means the object with this path. */
function isIn(path: string, name: string): boolean {
  return `/${path}`.endsWith(`/${name}`);
}
