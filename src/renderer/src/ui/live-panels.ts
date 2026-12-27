import type { LiveMessage } from '../../../shared/live-game';
import type { LivePictureRequest } from '../../../shared/live-picture';
import type { Editor } from '../core/editor';
import { LiveGame, type LiveGameOptions } from '../core/live-game';
import { GamePicture } from '../viewport/game-picture';
import type { Viewport } from '../viewport/viewport';
import { closeContextMenu } from './context-menu';
import { h } from './dom';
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
  /** What the Scene view of the open scene is in. */
  sceneView: HTMLElement;
  /** Its Scene view, or null if it could not start. */
  view: () => Viewport | null;
  /** Makes a Scene view that lies over the picture that the game draws for it. */
  createView: (container: HTMLElement, editor: Editor, picture: GamePicture) => Viewport;
  /** Tells the game how to draw that picture. */
  look: (session: string, request: LivePictureRequest) => void;
  /** Shows the picture under an element, or stops that. */
  showPicture: (area: HTMLElement | null) => void;
}

/** What is only there once a game was played. */
interface GameParts {
  game: LiveGame;
  picture: GamePicture;
  hierarchy: HierarchyPanel;
  inspector: InspectorPanel;
}

/**
 * Shows the game of Play in Editor in the Hierarchy, the Inspector and the Scene view while it runs. It
 * has its own ones, which take the place of those for the open scene, so after the game those are as they
 * were.
 */
export class LivePanels {
  private parts: GameParts | null = null;
  /** The Scene view of the game. It is there only while a game runs, as it needs the graphics card. */
  private _view: Viewport | null = null;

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

  /** The Scene view that can be seen: of the open scene, or of the game. */
  get view(): Viewport | null {
    return this.isLive ? this._view : this.options.view();
  }

  private get shown(): GameParts | null {
    return this.isLive ? this.parts : null;
  }

  /** Call it with everything that the running game tells. */
  receive(message: LiveMessage): void {
    this.parts ??= this.create();
    const { game, picture } = this.parts;
    if (message.picture) return picture.receive(message.picture);
    if (!message.reply) picture.start(message.session);
    game.receive(message);
  }

  /** Call it when one of the panels can be seen again. */
  refresh(): void {
    this.shown?.game.refresh();
  }

  /** Call it when the game is over. */
  stop(): void {
    this.parts?.game.stop();
    this.parts?.picture.stop();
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
    const picture = new GamePicture(options.look, (id) => game.isChanging(id));
    const hierarchy = new HierarchyPanel(game.editor, undefined, () => this._view);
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
    // The tools of the toolbar and what they do are the same for both.
    const { editor } = options;
    const useSameTools = (): void => {
      game.editor.setTool(editor.tool);
      game.editor.setSpace(editor.space);
      game.editor.setSnap(editor.snap);
    };
    useSameTools();
    for (const event of ['tool-changed', 'space-changed', 'snap-changed'] as const) {
      editor.events.on(event, useSameTools);
    }
    game.events.on('active-changed', (isActive) => {
      this.swap(isActive);
      if (isActive) this.openView();
      else this.closeView();
    });
    return { game, picture, hierarchy, inspector };
  }

  /** Starts where the user looks at the open scene. */
  private openView(): void {
    const { editor, sceneView, view, createView, showPicture } = this.options;
    if (!this.parts || !view()) return;
    // The tools of packages are for the open scene, which cannot be seen now.
    editor.setPackageTool(null);
    const container = h('div', { class: 'scene-view shows-game' });
    sceneView.after(container);
    try {
      this._view = createView(container, this.parts.game.editor, this.parts.picture);
    } catch (error) {
      console.error('Could not show the running game in the Scene view:', error);
      container.remove();
      return;
    }
    look(view()!, this._view);
    showPicture(container);
  }

  /** The user goes on from where they looked at the game. */
  private closeView(): void {
    const { view, showPicture } = this.options;
    const { _view: shown } = this;
    if (!shown) return;
    this._view = null;
    showPicture(null);
    const open = view();
    if (open) {
      look(shown, open);
      // So it is remembered like a move of the user there.
      open.events.emit('camera-moved', undefined);
      open.events.emit('speed-changed', open.cameraSpeed);
    }
    const container = shown.canvas.parentElement;
    shown.dispose();
    container?.remove();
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

/** Has one Scene view show the same place as another one, from the same side. */
function look(from: Viewport, to: Viewport): void {
  to.cameraOrthographic = from.cameraOrthographic;
  to.cameraView = from.cameraView;
  to.cameraSpeed = from.cameraSpeed;
}
