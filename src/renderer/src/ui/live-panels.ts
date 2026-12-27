import type { LiveMessage } from '../../../shared/live-game';
import type { Editor } from '../core/editor';
import { LiveGame, type LiveGameOptions } from '../core/live-game';
import { closeContextMenu } from './context-menu';
import { HierarchyPanel } from './hierarchy-panel';
import { InspectorPanel } from './inspector-panel';
import type { PackageManager } from './package-manager';
import type { ProjectController } from './project-controller';
import type { ProjectPanel } from './project-panel';
import { finishEditing } from './script-fields';

export interface LivePanelsOptions extends LiveGameOptions {
  /** The editor with the open scene, and the panels that show it. */
  editor: Editor;
  hierarchy: HierarchyPanel;
  inspector: InspectorPanel;
  project: ProjectPanel;
  files?: ProjectController;
  packageManager?: PackageManager;
  /** Makes sure that the Hierarchy can be seen. */
  revealHierarchy: () => void;
}

/** What is only there once a game was played. */
interface GameParts {
  game: LiveGame;
  hierarchy: HierarchyPanel;
  inspector: InspectorPanel;
}

/**
 * Shows the game of Play in Editor in the Hierarchy and the Inspector while it runs. It has a pair of its
 * own that takes the place of the ones for the open scene, so after the game those are as they were.
 */
export class LivePanels {
  private parts: GameParts | null = null;

  constructor(private readonly options: LivePanelsOptions) {}

  /** Whether the panels show a game. */
  get isLive(): boolean {
    return this.parts?.game.isActive ?? false;
  }

  /** Whose objects the panels show: the open scene, or the game. */
  get editor(): Editor {
    return this.shown?.game.editor ?? this.options.editor;
  }

  get hierarchy(): HierarchyPanel {
    return this.shown?.hierarchy ?? this.options.hierarchy;
  }

  get inspector(): InspectorPanel {
    return this.shown?.inspector ?? this.options.inspector;
  }

  private get shown(): GameParts | null {
    return this.isLive ? this.parts : null;
  }

  /** Call it with everything that the running game tells. */
  receive(message: LiveMessage): void {
    this.parts ??= this.create();
    this.parts.game.receive(message);
  }

  /** Call it when one of the panels can be seen again. */
  refresh(): void {
    this.shown?.game.refresh();
  }

  /** Call it when the game is over. */
  stop(): void {
    this.parts?.game.stop();
  }

  /** Selects the objects of the game that were made from these of the open scene, if there are any. */
  selectSame(objects: readonly { id: string }[]): void {
    if (!this.shown) return;
    const { editor, hierarchy } = this;
    const same = objects.flatMap(({ id }) => editor.scene.findById(id) ?? []);
    if (same.length === 0) return;
    hierarchy.expandTo(same);
    editor.setSelection(same);
  }

  private create(): GameParts {
    const { options } = this;
    const game = new LiveGame(options.editor, options);
    const hierarchy = new HierarchyPanel(game.editor);
    hierarchy.events.on('reveal-requested', options.revealHierarchy);
    const inspector = new InspectorPanel(
      game.editor,
      options.project,
      options.files,
      undefined,
      options.packageManager,
    );
    for (const { element } of [hierarchy, inspector]) element.classList.add('shows-game');
    hierarchy.element.hidden = true;
    inspector.isShown = false;
    options.hierarchy.element.after(hierarchy.element);
    options.inspector.element.after(inspector.element);
    // The Scene view shows the open scene, where the object is maybe somewhere else.
    game.editor.events.on('frame-requested', (objects) => {
      const { editor } = options;
      const same = objects.flatMap(({ id }) => editor.scene.findById(id) ?? []);
      if (same.length > 0) editor.events.emit('frame-requested', same);
    });
    game.events.on('active-changed', (isActive) => this.swap(isActive));
    return { game, hierarchy, inspector };
  }

  private swap(isActive: boolean): void {
    if (!this.parts) return;
    const { game, ...live } = this.parts;
    const { options } = this;
    const [from, to] = isActive ? [options, live] : [live, options];
    // A menu that is open is about objects that are not shown anymore.
    closeContextMenu();
    finishEditing(from.hierarchy.element);
    if (isActive) live.hierarchy.collapsedObjects = options.hierarchy.collapsedObjects;
    from.hierarchy.element.hidden = true;
    from.inspector.isShown = false;
    options.project.actOn(isActive ? game.editor : options.editor);
    to.hierarchy.element.hidden = false;
    to.inspector.isShown = true;
  }
}
