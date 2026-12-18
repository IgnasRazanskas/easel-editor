import {
  EMPTY_ANIM_GRAPH,
  type AnimGraph,
  type AnimParameterType,
} from '../../../shared/anim-graph';
import type { MenuCommand } from '../../../shared/ipc';
import {
  addParameter,
  addState,
  addTransition,
  moveNode,
  nodeName,
  removeState,
  removeTransition,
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
import { shortPath } from './asset-field';
import { closeContextMenu, isMenuOpen, showContextMenu, type MenuEntry } from './context-menu';
import { h, isTyping } from './dom';
import type { Field } from './fields';
import { icon } from './icons';
import { showNotification } from './notifications';
import { nameOf } from './project-entries';
import { finishEditing } from './script-fields';

type Point = [number, number];

/**
 * The window in which an animation graph is edited: its parameters on the left, its states and
 * transitions in the middle, and what is selected of them on the right. It covers the panels, and
 * opens when the library says that a graph is requested. Every change is saved by itself and can be
 * undone.
 */
export class AnimGraphEditor implements GraphEditing {
  private readonly title = h('div', { class: 'graph-title' });
  private readonly canvas = new AnimGraphCanvas({
    select: (target) => this.select(target),
    move: (node, position) => this.edit('Move State', (graph) => moveNode(graph, node, position)),
    connect: (from, to) => this.connect(from, to),
    rename: () => this.renameSelected(),
    showMenu: (target, e, at) => showContextMenu(e.clientX, e.clientY, this.menu(target, at)),
  });
  private readonly parameters = new Side('Parameters');
  private readonly details = new Side('Selection');
  private readonly element: HTMLElement;
  /** Null while the window is closed. */
  private path: string | null = null;
  private selection: GraphSelection = null;
  /** How many states and transitions there were when they were last shown. */
  private counts = { states: 0, transitions: 0 };
  private opened: AbortController | null = null;

  constructor(readonly editor: Editor) {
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
    this.element = h(
      'div',
      {
        class: 'graph-editor',
        attrs: { role: 'dialog', 'aria-label': 'Animation Graph', tabindex: '-1' },
      },
      h('div', { class: 'graph-header' }, icon('animGraph'), this.title, add, showAll, close),
      h(
        'div',
        { class: 'graph-body' },
        this.parameters.element,
        this.canvas.element,
        this.details.element,
      ),
    );

    const { library } = editor;
    library.events.on('graph-requested', (path) => this.open(path));
    library.animGraphs.events.on('changed', () => this.update());
    library.events.on('changed', () => this.update()); // the clips may be other ones
  }

  get isOpen(): boolean {
    return this.path !== null;
  }

  get graph(): Readonly<AnimGraph> {
    return this.editor.library.animGraphs.get(this.path) ?? EMPTY_ANIM_GRAPH;
  }

  open(path: string): void {
    if (!this.editor.library.animGraphs.get(path)) {
      const hint = 'Right-click it to open it in the code editor.';
      showNotification(`${shortPath(path)} is not a valid animation graph. ${hint}`);
      return;
    }
    this.close();
    closeContextMenu();
    const before = document.activeElement;
    this.path = path;
    this.selection = null;
    this.title.textContent = shortPath(path);
    document.body.append(this.element);
    this.update();
    this.canvas.frame();
    this.element.focus({ preventScroll: true });
    this.opened = new AbortController();
    const { signal } = this.opened;
    // Capture, to run before the shortcuts of the editor.
    const options = { capture: true, signal };
    window.addEventListener('keydown', (e) => this.onKey(e), options);
    signal.addEventListener('abort', () => {
      if (before instanceof HTMLElement) before.focus({ preventScroll: true });
    });
  }

  close(): void {
    if (this.path === null) return;
    finishEditing(this.element);
    this.path = null;
    this.element.remove();
    this.opened?.abort();
  }

  edit(label: string, change: (graph: Readonly<AnimGraph>) => AnimGraph): void {
    const { path, editor } = this;
    if (path === null) return;
    const { history, library } = editor;
    history.transact(label, () => library.animGraphs.change(path, change(this.graph), history));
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
    const entries = this.graph.states.flatMap(({ name }, index): MenuEntry[] =>
      index === node ? [] : [{ label: name, action: () => this.connect(node, index) }],
    );
    const none = { label: 'No other state yet', disabled: true, action: () => undefined };
    return entries.length > 0 ? entries : [none];
  }

  /**
   * Carries out a command of the application menu that means something else in this window.
   * @returns False if it still has to be carried out.
   */
  runCommand({ kind }: MenuCommand): boolean {
    if (!this.isOpen) return false;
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
      case 'create-empty':
      case 'create-primitive':
        this.close(); // so that the new object can be seen
        return false;
      default:
        return false;
    }
  }

  private update(): void {
    const { path, editor } = this;
    if (path === null) return;
    const { library } = editor;
    if (!library.animGraphs.get(path)) {
      this.close(); // its file was deleted or moved
      return;
    }
    const { graph } = this;
    const counts = { states: graph.states.length, transitions: graph.transitions.length };
    const kind = this.selection?.kind === 'node' ? 'states' : 'transitions';
    // The selected one may be gone, or have another index.
    if (counts[kind] !== this.counts[kind]) this.selection = null;
    this.counts = counts;

    const clips = new Set(library.pathsOfType('animation'));
    const { selection } = this;
    this.canvas.show(graph, selection, (clip) => !clips.has(clip));
    this.parameters.show(parametersKey(graph), () => parametersPanel(this));
    this.details.show(selectionKey(this, selection), () => selectionPanel(this, selection));
  }

  // --- Commands --------------------------------------------------------------------------

  private addState([x, y]: Point, clip: string | null = null): void {
    const taken = new Set(this.graph.states.map((state) => String(state.position)));
    let position: Point = [Math.round(x / 10) * 10, Math.round(y / 10) * 10];
    while (taken.has(String(position))) position = [position[0] + 20, position[1] + 20];
    const name = clip === null ? undefined : nameOf(shortPath(clip));
    this.edit('Add State', (graph) => addState(graph, { name, clip, position }));
    this.select({ kind: 'node', node: this.graph.states.length - 1 });
    if (clip === null) this.renameSelected();
  }

  private connect(from: GraphNode, to: number): void {
    this.edit('Add Transition', (graph) =>
      addTransition(graph, nodeName(graph, from), nodeName(graph, to)),
    );
    this.select({ kind: 'transition', index: this.graph.transitions.length - 1 });
  }

  /** Lets the user type another name for the selected state. */
  private renameSelected(): void {
    if (this.selection?.kind === 'node') this.details.focus('Name');
  }

  private deleteSelected(): void {
    const { selection } = this;
    if (selection?.kind === 'transition') {
      this.edit('Delete Transition', (graph) => removeTransition(graph, selection.index));
    } else if (selection && selection.node !== 'any') {
      const { node } = selection;
      this.edit('Delete State', (graph) => removeState(graph, node));
    }
  }

  private menu(target: GraphSelection, at: Point): MenuEntry[] {
    const remove = { label: 'Delete', shortcut: 'Del', action: () => this.deleteSelected() };
    if (target?.kind === 'transition') return [remove];
    if (target) {
      const { node } = target;
      const connect = { label: 'Make Transition', submenu: this.connectEntries(node) };
      if (node === 'any') return [connect];
      const name = nodeName(this.graph, node);
      const start = (graph: Readonly<AnimGraph>): AnimGraph => ({ ...graph, start: name });
      return [
        connect,
        {
          label: 'Start With This State',
          disabled: this.graph.start === name,
          action: () => this.edit('Set Start State', start),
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

  /** The keys of this window. The other ones must not act on the scene behind it. */
  private onKey(e: KeyboardEvent): void {
    const isModified = e.ctrlKey || e.metaKey || e.altKey;
    const isUndo = isModified && (e.code === 'KeyZ' || e.code === 'KeyY');
    if (isTyping(e.target) || isUndo) return;
    e.stopPropagation();
    if (isMenuOpen() || isModified) return;
    if (e.key === 'Escape') this.close();
    else if (e.key === 'Delete') this.deleteSelected();
    else if (e.key === 'F2') this.renameSelected();
    else if (e.code === 'KeyF') this.canvas.frame();
    else return;
    e.preventDefault();
  }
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
