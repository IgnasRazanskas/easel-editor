import {
  EMPTY_ANIM_GRAPH,
  type AnimGraph,
  type AnimParameterType,
  type AnimStates,
} from '../../../shared/anim-graph';
import type { MenuCommand } from '../../../shared/ipc';
import {
  addLayer,
  addParameter,
  addState,
  addTransition,
  changeStates,
  moveNode,
  nodeName,
  removeState,
  removeTransition,
  statesOf,
  type GraphNode,
} from '../core/anim-graph-edits';
import type { Editor } from '../core/editor';
import { AnimGraphCanvas, NODE_SIZE, type GraphSelection } from './anim-graph-canvas';
import {
  parametersKey,
  parametersPanel,
  selectionKey,
  selectionPanel,
  type GraphEditing,
} from './anim-graph-fields';
import { layersKey, layersPanel } from './anim-graph-layers';
import { shortPath } from './asset-field';
import { closeContextMenu, isMenuOpen, showContextMenu, type MenuEntry } from './context-menu';
import { h, isTyping } from './dom';
import type { Field } from './fields';
import type { FocusTracker } from './focus-area';
import { icon } from './icons';
import type { Layout } from './layout';
import { showNotification } from './notifications';
import { startPointerDrag } from './pointer-drag';
import { nameOf } from './project-entries';
import { finishEditing } from './script-fields';
import { askToSave } from './settings-dialog';

type Point = [number, number];

/**
 * One dock panel edits the requested graph. Its position belongs to the layout, while the
 * choice of file lasts only as long as this project is open.
 */
export class AnimGraphEditor implements GraphEditing {
  private readonly title = h('div', { class: 'graph-title' });
  private readonly canvas = new AnimGraphCanvas({
    select: (target) => this.select(target),
    move: (node, position) =>
      this.editStates('Move State', (states) => moveNode(states, node, position)),
    connect: (from, to) => this.connect(from, to),
    rename: () => this.renameSelected(),
    showMenu: (target, e, at) => showContextMenu(e.clientX, e.clientY, this.menu(target, at)),
  });
  private readonly layers = new Side('Layers');
  private readonly parameters = new Side('Parameters');
  private readonly details = new Side('Selection');
  private readonly element: HTMLElement;
  path: string | null = null;
  /** The one whose states are shown: 0 for the first, and then those of `layers` in the graph. */
  layer = 0;
  private selection: GraphSelection = null;
  /** How many states and transitions there were when they were last shown. */
  private counts = { states: 0, transitions: 0 };

  constructor(
    readonly editor: Editor,
    private readonly layout: Layout,
    private readonly focus: FocusTracker,
    /** Saves the changes of these files. Resolves to whether that worked. */
    private readonly save: (paths: readonly string[]) => Promise<boolean> = () =>
      Promise.resolve(true),
  ) {
    const add = h('button', { class: 'list-add', text: 'Add State', attrs: { type: 'button' } });
    add.addEventListener('click', () => {
      const [x, y] = this.canvas.centre;
      this.addState([x - NODE_SIZE[0] / 2, y - NODE_SIZE[1] / 2]);
    });
    const showAll = h('button', {
      class: 'list-add',
      text: 'Show All',
      title: 'Show the whole graph (F)',
      attrs: { type: 'button' },
    });
    showAll.addEventListener('click', () => this.canvas.frame());
    const closeAttrs = { type: 'button', 'aria-label': 'Close' };
    const close = h(
      'button',
      { class: 'icon-button', title: 'Close (Esc)', attrs: closeAttrs },
      icon('close'),
    );
    close.addEventListener('click', () => this.close());
    const body = h('div', { class: 'graph-body' });
    const left = h('div', { class: 'graph-column' }, this.layers.element, this.parameters.element);
    body.append(
      left,
      sideResizer(body, left, 'Parameters', 1, '--graph-parameters-width'),
      this.canvas.element,
      sideResizer(body, this.details.element, 'Selection', -1, '--graph-selection-width'),
      this.details.element,
    );
    this.element = h(
      'div',
      { class: 'graph-editor', attrs: { tabindex: '-1' } },
      h('div', { class: 'graph-header' }, icon('animGraph'), this.title, add, showAll, close),
      body,
    );

    this.showEmpty();
    const { library } = editor;
    library.events.on('graph-requested', (path) => this.open(path));
    library.animGraphs.events.on('changed', () => this.update());
    library.events.on('unsaved-changed', () => this.showTitle());
    layout.askBeforeClose('animGraph', () => this.canClose());
    library.events.on('changed', () => this.update()); // the clips may be other ones
  }

  private get focused(): boolean {
    return this.focus.area === 'animGraph' && this.layout.isActive('animGraph');
  }

  private showEmpty(): void {
    this.path = null;
    this.selection = null;
    this.layout.animGraphView.replaceChildren(
      h('div', {
        class: 'graph-empty',
        text: 'Double-click an animation graph in the Project panel to edit it.',
      }),
    );
  }

  get graph(): Readonly<AnimGraph> {
    return this.editor.library.animGraphs.get(this.path) ?? EMPTY_ANIM_GRAPH;
  }

  get states(): Readonly<AnimStates> {
    return statesOf(this.graph, this.layer);
  }

  open(path: string): void {
    if (!this.editor.library.animGraphs.get(path)) {
      const hint = 'Right-click it to open it in the code editor.';
      showNotification(`${shortPath(path)} is not a valid animation graph. ${hint}`);
      return;
    }
    finishEditing(this.element);
    closeContextMenu();
    this.path = path;
    this.layer = 0;
    this.selection = null;
    this.layout.animGraphView.replaceChildren(this.element);
    this.layout.show('animGraph');
    this.update();
    this.canvas.frame();
    this.element.focus({ preventScroll: true });
  }

  private close(): void {
    finishEditing(this.element);
    this.layout.close('animGraph');
  }

  /** Asks what to do with changes of the graph that are not saved. */
  private canClose(): true | Promise<boolean> {
    const { path } = this;
    return path === null || !this.editor.library.unsaved.has(path) || this.askAbout(path);
  }

  private async askAbout(path: string): Promise<boolean> {
    const { editor } = this;
    const question = `Save the changes to ${path}?`;
    const answer = await askToSave(document.body, question, 'Save changes');
    if (answer === 'discard') editor.library.revert([path], editor.history);
    return answer === 'save' ? this.save([path]) : answer === 'discard';
  }

  /** The file, with `*` if it has changes that are not saved, and the layer that is shown. */
  private showTitle(): void {
    const { path } = this;
    if (path === null) return;
    const layer = this.graph.layers[this.layer - 1];
    const mark = this.editor.library.unsaved.has(path) ? '*' : '';
    this.title.textContent = shortPath(path) + mark + (layer ? ` ▸ ${layer.name}` : '');
  }

  edit(label: string, change: (graph: Readonly<AnimGraph>) => AnimGraph): void {
    const { path, editor } = this;
    if (path === null) return;
    const { history, library } = editor;
    history.transact(label, () => library.animGraphs.change(path, change(this.graph), history));
  }

  editStates(label: string, change: <T extends Readonly<AnimStates>>(states: T) => T): void {
    this.edit(label, (graph) => changeStates(graph, this.layer, change));
  }

  showLayer(layer: number): void {
    finishEditing(this.details.element);
    const isOther = layer !== this.layer;
    this.layer = layer;
    this.select(null);
    if (isOther) this.canvas.frame();
  }

  addLayer(): void {
    this.edit('Add Layer', addLayer);
    this.showLayer(this.graph.layers.length);
    this.details.focus('Name');
  }

  select(selection: GraphSelection): void {
    this.selection = selection;
    this.update();
  }

  addParameter(type: AnimParameterType): void {
    this.edit('Add Parameter', (graph) => addParameter(graph, type));
    this.parameters.focus(`Parameter ${Object.keys(this.graph.parameters).length} Name`);
  }

  connectEntries(node: GraphNode): MenuEntry[] {
    const entries = this.states.states.flatMap(({ name }, index): MenuEntry[] =>
      index === node ? [] : [{ label: name, action: () => this.connect(node, index) }],
    );
    const none = { label: 'No other state yet', disabled: true, action: () => undefined };
    return entries.length > 0 ? entries : [none];
  }

  /**
   * Carries out a command of the application menu that means something else in this panel.
   * @returns False if it still has to be carried out.
   */
  runCommand({ kind }: MenuCommand): boolean {
    if (!this.focused) return false;
    switch (kind) {
      case 'cut':
      case 'copy':
      case 'paste':
      case 'select-all':
        return !isTyping(document.activeElement); // otherwise it edits the text
      case 'delete':
        this.deleteSelected();
        return true;
      case 'frame-selected':
        this.canvas.frame();
        return true;
      case 'duplicate':
      case 'toggle-space':
        return true; // nothing to do it with
      default:
        return false;
    }
  }

  private update(): void {
    const { path, editor } = this;
    if (path === null) return;
    const { library } = editor;
    if (!library.animGraphs.get(path)) {
      this.showEmpty(); // its file was deleted or moved
      return;
    }
    const { graph } = this;
    if (this.layer > graph.layers.length) {
      this.layer = 0; // the one that was shown is gone, such as after an undo
      this.selection = null;
    }
    const { states } = this;
    const counts = { states: states.states.length, transitions: states.transitions.length };
    const kind = this.selection?.kind === 'node' ? 'states' : 'transitions';
    // The selected one may be gone, or have another index.
    if (counts[kind] !== this.counts[kind]) this.selection = null;
    this.counts = counts;

    const clips = new Set(library.pathsOfType('animation'));
    const { selection } = this;
    this.showTitle();
    this.canvas.show(states, selection, (clip) => !clips.has(clip));
    this.layers.show(layersKey(graph), () => layersPanel(this));
    this.parameters.show(parametersKey(graph), () => parametersPanel(this));
    this.details.show(selectionKey(this, selection), () => selectionPanel(this, selection));
  }

  // --- Commands --------------------------------------------------------------------------

  private addState([x, y]: Point, clip: string | null = null): void {
    const taken = new Set(this.states.states.map((state) => String(state.position)));
    let position: Point = [Math.round(x / 10) * 10, Math.round(y / 10) * 10];
    while (taken.has(String(position))) position = [position[0] + 20, position[1] + 20];
    const name = clip === null ? undefined : nameOf(shortPath(clip));
    this.editStates('Add State', (states) => addState(states, { name, clip, position }));
    this.select({ kind: 'node', node: this.states.states.length - 1 });
    if (clip === null) this.renameSelected();
  }

  private connect(from: GraphNode, to: number): void {
    this.editStates('Add Transition', (states) =>
      addTransition(states, nodeName(states, from), nodeName(states, to)),
    );
    this.select({ kind: 'transition', index: this.states.transitions.length - 1 });
  }

  /** Lets the user type another name for the selected state. */
  private renameSelected(): void {
    if (this.selection?.kind === 'node') this.details.focus('Name');
  }

  private deleteSelected(): void {
    const { selection } = this;
    if (selection?.kind === 'transition') {
      this.editStates('Delete Transition', (states) => removeTransition(states, selection.index));
    } else if (selection && selection.node !== 'any') {
      const { node } = selection;
      this.editStates('Delete State', (states) => removeState(states, node));
    }
  }

  private menu(target: GraphSelection, at: Point): MenuEntry[] {
    const remove = { label: 'Delete', shortcut: 'Del', action: () => this.deleteSelected() };
    if (target?.kind === 'transition') return [remove];
    if (target) {
      const { node } = target;
      const connect = { label: 'Make Transition', submenu: this.connectEntries(node) };
      if (node === 'any') return [connect];
      const name = nodeName(this.states, node);
      return [
        connect,
        {
          label: 'Start With This State',
          disabled: this.states.start === name,
          action: () =>
            this.editStates('Set Start State', (states) => ({ ...states, start: name })),
        },
        { separator: true },
        { label: 'Rename', shortcut: 'F2', action: () => this.renameSelected() },
        remove,
      ];
    }
    const clips = this.editor.library.pathsOfType('animation').map((clip): MenuEntry => {
      return { label: shortPath(clip), action: () => this.addState(at, clip) };
    });
    return [
      { label: 'Add State', action: () => this.addState(at) },
      ...(clips.length > 0 ? [{ label: 'Add State With Clip', submenu: clips }] : []),
      { separator: true },
      { label: 'Show All', shortcut: 'F', action: () => this.canvas.frame() },
    ];
  }

  /** Leave text editing, undo, redo and panel maximization to the shared shortcuts. */
  handleShortcut(e: KeyboardEvent): boolean {
    if (!this.focused || e.defaultPrevented || isTyping(e.target)) return false;
    const isModified = e.ctrlKey || e.metaKey || e.altKey;
    const isUndo = isModified && (e.code === 'KeyZ' || e.code === 'KeyY');
    if (isUndo || (e.shiftKey && e.code === 'Space')) return false;
    // Escape first ends fullscreen, and only the next one closes the graph.
    if (e.key === 'Escape' && this.layout.fullscreen && !isMenuOpen()) return false;
    if (isMenuOpen() || isModified) return true;
    if (e.key === 'Escape') this.close();
    else if (e.key === 'Delete') this.deleteSelected();
    else if (e.key === 'F2') this.renameSelected();
    else if (e.code === 'KeyF') this.canvas.frame();
    else return true; // Other scene shortcuts do not apply here.
    e.preventDefault();
    return true;
  }
}

function sideResizer(
  body: HTMLElement,
  panel: HTMLElement,
  label: string,
  direction: 1 | -1,
  widthProperty: string,
): HTMLElement {
  const handle = h('div', {
    class: 'graph-resizer splitter splitter-x',
    attrs: { role: 'separator', 'aria-orientation': 'vertical', 'aria-label': label },
  });
  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    const startWidth = panel.getBoundingClientRect().width;
    const startX = event.clientX;
    let resized = false;
    handle.classList.add('dragging');
    startPointerDrag(handle, event, {
      move(_dx, _dy, pointer) {
        const width = startWidth + direction * (pointer.clientX - startX);
        body.style.setProperty(widthProperty, `${width}px`);
        resized = true;
      },
      end() {
        handle.classList.remove('dragging');
        if (resized) {
          // Keep the width allowed by the grid, even if the pointer went past its limits.
          body.style.setProperty(widthProperty, `${panel.getBoundingClientRect().width}px`);
        }
      },
    });
  });
  return handle;
}

/** One of the panels next to the graph. Its fields are only made again when there are other ones. */
class Side {
  readonly element: HTMLElement;
  private key: string | null = null;
  private field: Field | null = null;

  constructor(label: string) {
    this.element = h('div', {
      class: 'graph-side',
      attrs: { role: 'region', 'aria-label': label },
    });
  }

  /** @param key Says which fields there are, so it only differs if they have to be made again. */
  show(key: string, make: () => Field): void {
    if (key === this.key) {
      this.field?.refresh();
      return;
    }
    this.key = key;
    const focused = document.activeElement;
    const label = focused && this.element.contains(focused) ? labelOf(focused) : null;
    finishEditing(this.element);
    this.field = make();
    this.element.replaceChildren(this.field.element);
    if (label !== null) this.focus(label);
  }

  /** Gives the keyboard focus to a field or button, by what it is called. */
  focus(label: string): void {
    const controls = [...this.element.querySelectorAll<HTMLElement>('input, select, button')];
    const control = controls.find((element) => labelOf(element) === label);
    control?.focus();
    if (control instanceof HTMLInputElement) control.select();
  }
}

function labelOf(element: Element): string {
  return element.getAttribute('aria-label') ?? element.textContent;
}
