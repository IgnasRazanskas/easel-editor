import type { LiveMessage, LiveObject, LiveReply, LiveRequest } from '../../../shared/live-game';
import type { LookColor, SceneIcon } from '../../../shared/object-looks';
import type { Component, ComponentData } from './component';
import { PackageComponent } from './components/package';
import { getComponentDefinition } from './components/registry';
import { TransformComponent } from './components/transform';
import { Editor } from './editor';
import { Emitter } from './events';
import { GameObject } from './game-object';
import { LiveEditLog } from './live-edits';
import { Scene } from './scene';

/** How long to wait before asking again, in milliseconds. */
const MIN_WAIT = 100;
/** So the game and the editor spend at most about 5 and 10 percent of their time on this. */
const GAME_COST = 20;
const EDITOR_COST = 10;
/** Several edits at once, such as while something is dragged, are sent together. */
const EDIT_WAIT = 15;

export interface LiveGameOptions {
  /** Asks the running game for something. It answers with {@link LiveGame.receive}. */
  ask: (session: string, request: LiveRequest) => void;
  /** Whether the user can see the objects of the game now. */
  isShown: () => boolean;
}

/**
 * The running game of Play in Editor as an editor of its own, so the Hierarchy and the Inspector can
 * show and change it like a scene. It asks the game again and again what is new, and tells it what the
 * user changed. The scene that is really open is left alone.
 */
export class LiveGame {
  /** Emitted when the game can be shown, and when it is over. */
  readonly events = new Emitter<{ 'active-changed': boolean }>();
  readonly editor: Editor;
  private readonly resetLibrary: () => void;
  private readonly edits = new LiveEditLog();
  /** The objects that were changed by the edits that the game has not answered yet. */
  private sent = new Set<string>();
  /** The ids of the objects that the game has, as far as the editor was told. */
  private inGame = new Set<string>();
  /** Objects that the game has to send again. */
  private resend = new Set<string | null>();
  private session: string | null = null;
  /** Whether everything is to come, because the game started just now. */
  private isNew = true;
  private _isActive = false;
  /** The game did not answer yet. */
  private isWaiting = false;
  private isApplying = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** @param real The editor with the scene that is open. */
  constructor(
    private readonly real: Editor,
    private readonly options: LiveGameOptions,
  ) {
    const { library, reset } = real.library.forGame();
    this.resetLibrary = reset;
    this.editor = new Editor(new Scene(), { library, clipboard: real.clipboard, isGame: true });
    this.editor.events.on('scene-replaced', (scene) => this.watch(scene));
    this.watch(this.editor.scene);
    for (const store of [library.materials, library.postProcessing]) {
      store.events.on('edited', ({ path, data }) => {
        this.edits.recordAsset(path, data);
        this.sendSoon();
      });
    }
    // What is selected is asked for at once.
    this.editor.events.on('selection-changed', () => this.sendSoon());
  }

  /** Whether {@link editor} has the objects of a game. */
  get isActive(): boolean {
    return this._isActive;
  }

  /** Whether the user changed an object and the game did not take that over yet. */
  isChanging(id: string): boolean {
    return this.edits.has(id) || this.sent.has(id);
  }

  /** Call it with everything that the game tells. */
  receive({ session, reply }: LiveMessage): void {
    if (!reply) {
      // It has started, maybe not for the first time. What was changed in it is gone then.
      this.session = session;
      this.isNew = true;
      this.isWaiting = false;
      this.edits.clear();
      this.sent.clear();
      this.resend.clear();
      this.send();
      return;
    }
    if (session !== this.session) return;
    this.isWaiting = false;
    this.sent.clear();
    const start = performance.now();
    this.apply(reply);
    // The panels show it before this runs, which counts too.
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      const cost = performance.now() - start;
      if (this.edits.isEmpty) {
        this.sendIn(Math.max(MIN_WAIT, reply.cost * GAME_COST, cost * EDITOR_COST));
      } else this.send();
    });
  }

  /** Call it when the user can see the objects of the game again. */
  refresh(): void {
    this.sendSoon();
  }

  /** Call it when the game is over. */
  stop(): void {
    clearTimeout(this.timer);
    this.session = null;
    this.isWaiting = false;
    this.edits.clear();
    this.sent.clear();
    this.resend.clear();
    this.inGame.clear();
    if (!this._isActive) return;
    this._isActive = false;
    this.events.emit('active-changed', false);
    this.editor.newScene();
    this.editor.inspect('objects');
    this.resetLibrary();
  }

  private watch(scene: Scene): void {
    scene.events.on('change', (change) => {
      if (this.isApplying) return;
      this.edits.record(change);
      this.sendSoon();
    });
  }

  private sendSoon(): void {
    if (this.isApplying || this.isWaiting || this.session === null) return;
    this.sendIn(EDIT_WAIT);
  }

  private sendIn(delay: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.send(), delay);
  }

  private send(): void {
    if (this.session === null || this.isWaiting) return;
    const { editor, edits } = this;
    // The first time, it is not shown because there is nothing to show.
    if (!this.isNew && edits.isEmpty && !this.options.isShown()) return this.sendIn(500);
    this.disconnect();
    this.sent = new Set(edits.objectIds);
    const changes = edits.take(editor.scene, this.inGame);
    const resend = [...this.resend];
    this.resend.clear();
    this.isWaiting = true;
    this.options.ask(this.session, {
      watch: editor.selection.map(({ id }) => id),
      ...(changes ? { edits: changes } : {}),
      ...(resend.length > 0 ? { resend } : {}),
      ...(this.isNew ? { schemas: editor.library.allSchemas() } : {}),
    });
  }

  /** The objects of a game are not connected to prefabs, also not those that the user adds. */
  private disconnect(): void {
    const { scene, history } = this.editor;
    history.untracked(() => {
      for (const id of this.edits.objectIds) {
        for (const object of scene.findById(id)?.walk() ?? []) object.setPrefabLink(null);
      }
    });
  }

  private apply(reply: LiveReply): void {
    const { editor, isNew } = this;
    const { history } = editor;
    const gone = new Set<GameObject>();
    this.isApplying = true;
    try {
      if (isNew) this.resetLibrary();
      editor.setSceneName(reply.name);
      history.untracked(() => this.update(reply, isNew, gone));
      if (isNew) history.clear();
      else if (gone.size > 0) history.forget(gone);
      this.isNew = false;
      if (this._isActive) return;
      this.selectSame();
    } finally {
      this.isApplying = false;
    }
    this._isActive = true;
    this.events.emit('active-changed', true);
  }

  /** @param gone Gets the objects whose edits cannot be undone anymore. */
  private update(
    { objects, orders, removed }: LiveReply,
    isNew: boolean,
    gone: Set<GameObject>,
  ): void {
    const { scene } = this.editor;
    // What the user changed in the meantime is newer than what the game says.
    const usable = objects.filter(({ id }) => {
      if (!this.edits.has(id)) return true;
      if (scene.findById(id)) this.resend.add(id);
      return false;
    });
    this.addObjects(usable.filter(({ id }) => !scene.findById(id)));
    for (const data of usable) {
      this.inGame.add(data.id);
      const object = scene.findById(data.id);
      if (!object) continue;
      const parent = data.parent === null ? null : scene.findById(data.parent);
      if (parent === undefined || (parent && object.contains(parent))) this.resend.add(data.id);
      else if (object.parent !== parent) scene.move(object, parent);
      if (updateObject(object, data)) gone.add(object);
    }

    const ids = new Set(objects.map(({ id }) => id));
    const isGone = ({ id }: GameObject): boolean => !ids.has(id) && !this.edits.has(id);
    const old = isNew ? [...scene.objects()].filter(isGone).map(({ id }) => id) : removed;
    for (const id of old) {
      this.inGame.delete(id);
      const object = scene.findById(id);
      if (!object) continue;
      for (const node of object.walk()) gone.add(node);
      scene.remove(object);
    }

    for (const { parent, children } of orders) {
      if (this.edits.has(parent)) this.resend.add(parent);
      else this.arrange(parent, children);
    }
  }

  /** Puts new objects in the scene, each with everything in it at once. */
  private addObjects(list: readonly LiveObject[]): void {
    const { scene } = this.editor;
    const built = new Map<string, GameObject>();
    const tops: [GameObject, string | null][] = [];
    for (const data of list) {
      if (built.has(data.id)) continue;
      const object = createObject(data, this.lookOf(data.id));
      const parent = data.parent === null ? undefined : built.get(data.parent);
      if (parent) parent.attachChild(object, parent.children.length);
      else tops.push([object, data.parent]);
      built.set(data.id, object);
    }
    for (const [object, id] of tops) {
      const parent = id === null ? null : scene.findById(id);
      // The user deleted what it is in.
      if (parent !== undefined) scene.add(object, parent);
    }
  }

  /** The game knows nothing of how the user marked an object in the open scene. */
  private lookOf(id: string): { sceneIcon: SceneIcon | null; hierarchyColor: LookColor | null } {
    const { sceneIcon = null, hierarchyColor = null } = this.real.documentScene.findById(id) ?? {};
    return { sceneIcon, hierarchyColor };
  }

  private arrange(parentId: string | null, ids: readonly string[]): void {
    const { scene } = this.editor;
    const parent = parentId === null ? null : scene.findById(parentId);
    if (parent === undefined) return;
    const wanted = ids.flatMap((id) => {
      const object = scene.findById(id);
      return object?.parent === parent ? [object] : [];
    });
    wanted.forEach((object, index) => {
      const siblings = parent ? parent.children : scene.roots;
      if (siblings[index] !== object) scene.move(object, parent, index);
    });
  }

  /** At first, what was selected in the open scene is selected in the game too. */
  private selectSame(): void {
    const { real, editor } = this;
    const selection = real.selection.flatMap(({ id }) => editor.scene.findById(id) ?? []);
    editor.setSelection(selection);
    editor.inspect(real.inspected);
  }
}

function createObject(
  data: LiveObject,
  look: { sceneIcon: SceneIcon | null; hierarchyColor: LookColor | null },
): GameObject {
  const [transform, ...components] = readComponents(data.components);
  const { name, enabled, tags, isStatic } = readFields(data);
  const object = new GameObject(name, {
    id: data.id,
    enabled,
    tags,
    static: isStatic,
    transform,
    ...look,
  });
  for (const component of components) object.addComponent(component);
  return object;
}

/** @returns True if the object got or lost a component, so older edits of it do not fit anymore. */
function updateObject(object: GameObject, data: LiveObject): boolean {
  const { name, enabled, tags, isStatic } = readFields(data);
  object.setName(name);
  object.setEnabled(enabled);
  object.setTags(tags);
  object.setStatic(isStatic);

  let isRebuilt = false;
  const wanted = readComponents(data.components);
  const types = new Set(wanted.map(({ type }) => type));
  for (const component of [...object.components]) {
    if (types.has(component.type)) continue;
    object.removeComponent(component);
    isRebuilt = true;
  }
  wanted.forEach((component, index) => {
    const existing = object.getComponentByType(component.type);
    if (!existing) {
      object.addComponent(component, index);
      isRebuilt = true;
      return;
    }
    if (index > 0) object.moveComponent(existing, index);
    if (component instanceof PackageComponent && existing instanceof PackageComponent) {
      existing.replaceValues(component.saved);
    } else existing.applyValues(component.allProperties());
  });
  return isRebuilt;
}

function readFields({ name, enabled, tags, static: isStatic }: LiveObject): {
  name: string;
  enabled: boolean;
  tags: string[];
  isStatic: boolean | null;
} {
  return {
    name,
    enabled: enabled !== false,
    tags: Array.isArray(tags) ? tags.filter((tag) => typeof tag === 'string') : [],
    isStatic: typeof isStatic === 'boolean' ? isStatic : null,
  };
}

/** The Transform first, then the others. Those that make no sense are left out. */
function readComponents(
  list: readonly Record<string, unknown>[],
): [TransformComponent, ...Component[]] {
  let transform = new TransformComponent();
  const others = new Map<string, Component>();
  for (const data of list) {
    const type = data['type'];
    if (typeof type !== 'string') continue;
    try {
      const component = getComponentDefinition(type)?.fromJSON(data as ComponentData);
      if (component instanceof TransformComponent) transform = component;
      else if (component && !others.has(type)) others.set(type, component);
    } catch (error) {
      console.warn('The running game has something that the editor cannot show:', error);
    }
  }
  return [transform, ...others.values()];
}
