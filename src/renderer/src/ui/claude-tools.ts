import type { ToolResult } from '../../../shared/claude';
import {
  CLAUDE_TOOLS,
  DESCRIBE_EDITOR,
  PLACE_ACTIONS,
  SAVE_AFTER_CHANGE,
} from '../../../shared/claude-tools';
import { SCENE_FILE_EXTENSION } from '../../../shared/ipc';
import type { ObjectAction } from '../../../shared/object-actions';
import { packageOfType } from '../../../shared/component-types';
import { fileNameProblem, toProjectPath } from '../../../shared/project';
import { isRecord } from '../../../shared/records';
import { listPackageTypes } from '../core/components/package';
import { listComponentDefinitions } from '../core/components/registry';
import { scriptType } from '../core/components/script';
import type { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import {
  cleanPath,
  createObjects,
  describeComponentType,
  editAsStep,
  outline,
  requireObject,
  requirePrefab,
  updateObjects,
  type EditResult,
} from '../core/scene-edits';
import { serializeGameObject } from '../core/serialization';
import { UI_TEMPLATES } from '../core/ui-templates';
import { valuesEqual } from '../core/values';
import { worldPosition } from '../core/world-transform';
import {
  describeDocument,
  describeEditor,
  describeProject,
  findInProject,
  openScenePath,
  PROJECT_LISTS,
} from './claude-context';
import type { DocumentController } from './document-controller';
import { canRunObjectAction, runObjectAction, type ActionView } from './object-actions';
import type { FileActions } from './project-controller';

type Input = Record<string, unknown>;

export interface ToolContext {
  editor: Editor;
  documents: Pick<
    DocumentController,
    'openSceneFile' | 'save' | 'saveAll' | 'openPrefab' | 'closePrefab'
  >;
  files: Pick<FileActions, 'createScene'>;
  /** The scene view for placing objects, or null if it could not start. */
  view: ActionView | null;
  /** Resolves once the files that save themselves, such as prefabs, are written. */
  settled: () => Promise<void>;
  /** Opens a Play window. Resolves to false if that failed. */
  play: () => Promise<boolean>;
  /** Finds a tool that a package added. */
  packageTool: (name: string) => PackageToolRunner | undefined;
  /** Shows the user the question whether to add the package from this repository. */
  offerPackage: (url: string) => unknown;
}

interface PackageToolRunner {
  changes: boolean;
  run(input: Input): Promise<string>;
}

/** How often to look whether the user let go of a gizmo. */
const EDIT_WAIT_MS = 50;
const NOT_SAVED =
  'Note: It is not saved yet. Ask the user to save with File ▸ Save; a new scene has no file.';

/** The last call of each editor, which the next one waits for. */
const running = new WeakMap<Editor, Promise<unknown>>();

/**
 * Runs the tools that Claude has in the editor. Nothing here waits for the user or drops changes. After
 * a call that changed something, the scene and the open prefab are saved, also with the changes of
 * the user, and the undo history is cleared.
 */
export function runClaudeTool(
  context: ToolContext,
  name: string,
  input: Input,
): Promise<ToolResult> {
  // One at a time: a change made while the last one is written would count as saved, but is not.
  const last = running.get(context.editor) ?? Promise.resolve();
  const result = last.then(() => runNow(context, name, input));
  running.set(context.editor, result);
  return result;
}

/** Never rejects, so that the next call runs too. */
async function runNow(context: ToolContext, name: string, input: Input): Promise<ToolResult> {
  const packaged = context.packageTool(name);
  const run =
    name === DESCRIBE_EDITOR
      ? describeAll
      : (TOOLS[name] ?? (packaged && ((_: ToolContext, input: Input) => packaged.run(input))));
  const isSave = name === SAVE_AFTER_CHANGE;
  if (!run && !isSave) return { text: `There is no tool ${name}.`, isError: true };
  try {
    // An edit in the middle of a drag would become a part of it.
    while (context.editor.history.isInEdit) {
      await new Promise((resolve) => setTimeout(resolve, EDIT_WAIT_MS));
    }
    const text = run ? await run(context, input) : '';
    const changes =
      isSave ||
      packaged?.changes ||
      CLAUDE_TOOLS.some((tool) => tool.name === name && tool.changes);
    if (!changes || (await saveAndForget(context))) return { text };
    return { text: `${text}\n\n${NOT_SAVED}` };
  } catch (error) {
    return { text: error instanceof Error ? error.message : String(error), isError: true };
  }
}

/** Resolves to false, and keeps the undo history, if something could not be saved. */
async function saveAndForget({ editor, documents, settled }: ToolContext): Promise<boolean> {
  const isSaved = await documents.saveAll();
  await settled();
  if (isSaved) editor.clearHistory();
  return isSaved;
}

/** What a message of the user would tell. The undo history stays, as with such a message. */
async function describeAll(context: ToolContext, { save }: Input): Promise<string> {
  const { editor, documents, settled } = context;
  if (save === true) {
    await documents.saveAll();
    await settled();
  }
  return JSON.stringify({ editor: describeEditor(editor), project: describeProject(editor) });
}

const TOOLS: Record<string, (context: ToolContext, input: Input) => string | Promise<string>> = {
  get_scene({ editor }, { object }) {
    if (object !== undefined) return outline(editor, [requireObject(editor, object)]);
    const { scene, focus } = editor;
    const objects = scene.size === 0 ? 'No objects.' : outline(editor, scene.roots);
    const settings = focus ? '' : `\n\nScene settings: ${JSON.stringify(scene.settings)}`;
    return `${describeDocument(editor)}\n\n${objects}${settings}`;
  },

  get_objects({ editor }, { ids }) {
    const objects = readObjects(editor, ids).map((object) => {
      const data = serializeGameObject(object);
      delete data.prefab; // ids that mean nothing here
      const prefab = editor.prefabs.prefabOf(object)?.path;
      const changed = [...editor.prefabs.overriddenKeys(object)];
      return {
        ...data,
        children: object.children.map((child) => child.id),
        ...(object.parent ? { worldPosition: worldPosition(object) } : {}),
        ...(prefab === undefined ? {} : { prefab, changedOnInstance: changed }),
      };
    });
    return JSON.stringify(objects, null, 1);
  },

  get_project({ editor }, { kind, search = '' }) {
    if (typeof search !== 'string') throw new Error('search must be a text.');
    const kinds = PROJECT_LISTS.filter((list) => kind === undefined || list === kind);
    if (kinds.length === 0) throw new Error(`kind must be one of ${PROJECT_LISTS.join(', ')}.`);
    return findInProject(editor, kinds, search);
  },

  get_component_types({ editor }, { types }) {
    if (types !== undefined) {
      if (!Array.isArray(types)) throw new Error('types must be a list of texts.');
      const found = types.map((type) => describeComponentType(editor, String(type)));
      return found.map((type) => JSON.stringify(type)).join('\n');
    }
    const builtIn = listComponentDefinitions().map((d) => `${d.type} (${d.displayName})`);
    const packaged = listPackageTypes().map(
      ({ type, title }) => `${type} (${title}, of the package ${packageOfType(type)})`,
    );
    const scripts = editor.library.scripts.map((script) => scriptType(script.name));
    return [...builtIn, ...packaged, ...scripts].join('\n');
  },

  create_objects({ editor }, { parent, objects }) {
    const made = step(editor, 'create_objects', (notes) =>
      createObjects(editor, objects, parent, notes),
    );
    return report(`Created:\n${outline(editor, made.result)}`, made);
  },

  create_ui({ editor }, { template, parent }) {
    const known = UI_TEMPLATES.find((t) => t.template === template);
    if (!known) {
      const names = UI_TEMPLATES.map((t) => t.template).join(', ');
      throw new Error(`template must be one of ${names}.`);
    }
    const into = parent === undefined ? null : requireObject(editor, parent);
    const { result } = step(editor, 'create_ui', () =>
      editor.createUi(known.template, { parent: into, select: false }),
    );
    const screen = into === null && result.parent !== into ? result.parent : null;
    return `Created:\n${outline(editor, [screen ?? result])}`;
  },

  update_objects({ editor }, { objects }) {
    const changed = step(editor, 'update_objects', (notes) =>
      updateObjects(editor, objects, notes),
    );
    return report(`Changed ${changed.result.map(nameOf).join(', ')}.`, changed);
  },

  move_objects({ editor }, { ids, parent, after }) {
    const objects = readObjects(editor, ids);
    const next = after === undefined ? null : requireObject(editor, after);
    const into = parent === undefined ? (next?.parent ?? null) : requireObject(editor, parent);
    if (next && next.parent !== editor.parentFor(into)) {
      throw new Error(`${next.name} is not directly in that parent.`);
    }
    for (const object of objects) {
      refuseRoot(editor, object);
      if (into && object.contains(into)) throw new Error(`${object.name} contains that parent.`);
    }
    const anchor = next ? { object: next, place: 'after' as const } : undefined;
    step(editor, 'move_objects', () => editor.reparent(objects, into, anchor));
    return `Moved ${objects.map(nameOf).join(', ')}.`;
  },

  place_objects({ editor, view }, { ids, action }) {
    const objects = readObjects(editor, ids);
    if (typeof action !== 'string' || !PLACE_ACTIONS.includes(action)) {
      throw new Error(`action must be one of ${PLACE_ACTIONS.join(', ')}.`);
    }
    // The actions are about the selection, which the user gets back afterwards.
    const selection = editor.selection;
    editor.setSelection(objects);
    try {
      const placement = action as ObjectAction;
      if (!canRunObjectAction(editor, view, placement)) {
        throw new Error(
          view ? 'There is nothing to move.' : 'The Scene view did not start, which this needs.',
        );
      }
      step(editor, 'place_objects', () => runObjectAction(editor, view, placement));
    } finally {
      editor.setSelection(selection);
    }
    const placed = action === 'set-to-view' ? [objects.at(-1)!] : objects;
    const places = placed.map(
      (object) => `${nameOf(object)} at ${JSON.stringify(object.transform.position)}`,
    );
    return `Placed ${places.join(', ')} (relative to the parent).`;
  },

  duplicate_objects({ editor }, { ids }) {
    const objects = readObjects(editor, ids);
    for (const object of objects) refuseRoot(editor, object);
    const { result } = step(editor, 'duplicate_objects', () => editor.duplicate(objects));
    return `Created:\n${outline(editor, result)}`;
  },

  delete_objects({ editor }, { ids }) {
    const objects = readObjects(editor, ids);
    for (const object of objects) refuseRoot(editor, object);
    step(editor, 'delete_objects', () => editor.delete(objects));
    return `Deleted ${objects.map(nameOf).join(', ')}.`;
  },

  select_objects({ editor }, { ids, frame }) {
    const objects = readObjects(editor, ids);
    editor.setSelection(objects);
    if (frame === true) editor.frameSelected();
    return `Selected ${objects.map(nameOf).join(', ')}.`;
  },

  async create_prefab({ editor, settled }, { object: id, folder = 'prefabs' }) {
    const object = requireObject(editor, id);
    const path = folder === '' ? '' : cleanPath(folder).replace(/\/+$/, '');
    checkNames(path);
    const { result } = step(editor, 'create_prefab', () => editor.prefabs.create(object, path));
    await settled();
    return `Created ${result.path}. ${nameOf(object)} is an instance of it now.`;
  },

  async apply_to_prefab({ editor, settled }, { object: id }) {
    const object = requireObject(editor, id);
    const prefab = editor.prefabs.prefabOf(object);
    if (!prefab) throw new Error(`${object.name} is not an instance of a prefab.`);
    const overrides = editor.prefabs.overridesOf(object);
    if (overrides.length === 0) return `${object.name} has no changes to apply.`;
    step(editor, 'apply_to_prefab', () => editor.prefabs.apply(object, overrides));
    await settled();
    return `Applied ${overrides.length} changes to ${prefab.path}.`;
  },

  async open_prefab({ editor, documents }, { path }) {
    const prefab = requirePrefab(editor, path);
    if (editor.focus?.prefab !== prefab.id) refuseUnsavedPrefab(editor);
    await documents.openPrefab(prefab);
    if (editor.focus?.prefab !== prefab.id) throw new Error(`Could not open ${prefab.path}.`);
    return `${describeDocument(editor)}\n\n${outline(editor, editor.scene.roots)}`;
  },

  async close_prefab({ editor, documents }) {
    if (!editor.focus) throw new Error('No prefab is open.');
    refuseUnsavedPrefab(editor);
    await documents.closePrefab();
    return describeDocument(editor);
  },

  async create_scene(context, { path, open = true }) {
    const { editor, files } = context;
    const file = scenePath(path);
    checkNames(file);
    if (editor.library.files.some((f) => f.path.toLowerCase() === file.toLowerCase())) {
      throw new Error(`${file} exists already.`);
    }
    if (open === true) refuseUnsaved(editor);
    if (!(await files.createScene(file))) throw new Error(`Could not create ${file}.`);
    return open === true ? openScene(context, file) : `Created ${file}.`;
  },

  open_scene(context, { path }) {
    const file = scenePath(path);
    if (!context.editor.library.files.some((f) => f.path === file)) {
      throw new Error(`There is no ${file}. ${findInProject(context.editor, ['scenes'], '')}`);
    }
    refuseUnsaved(context.editor);
    return openScene(context, file);
  },

  add_package({ offerPackage }, { url }) {
    if (typeof url !== 'string' || !URL.canParse(url) || new URL(url).protocol !== 'https:') {
      throw new Error('url must be the https address of a Git repository.');
    }
    // The answer can take longer than a tool may.
    offerPackage(url);
    return 'Easel asks the user now. Finish your turn: with their next message, you have the tools and docs of the package if they added it.';
  },

  async save({ editor, documents, settled }) {
    if (!editor.focus && editor.document.path === null) {
      throw new Error('The scene has no file yet. Ask the user to save it with File ▸ Save.');
    }
    if (!(await documents.save())) throw new Error('It could not be saved. The user sees why.');
    await settled();
    return `Saved ${editor.prefabs.focused()?.path ?? openScenePath(editor)}.`;
  },

  update_scene_settings({ editor }, { settings }) {
    if (!isRecord(settings)) throw new Error('settings must be an object.');
    if (editor.focus) throw new Error('A prefab has no scene settings. Close the prefab first.');
    const { scene } = editor;
    const known = Object.keys(scene.settings);
    const unknown = Object.keys(settings).filter((name) => !known.includes(name));
    if (unknown.length > 0) {
      throw new Error(`There is no ${unknown.join(', ')}. Settings: ${known.join(', ')}`);
    }
    const changed = step(editor, 'update_scene_settings', (notes) => {
      scene.setSettings(settings);
      const now: Input = scene.settings;
      for (const [name, value] of Object.entries(settings)) {
        if (valuesEqual(now[name], value)) continue;
        notes.push(
          `${name} became ${JSON.stringify(now[name])}, because ${JSON.stringify(value)} is not possible.`,
        );
      }
    });
    return report('Changed the scene settings.', changed);
  },

  /** The main process waits for the game, and reads what it prints. */
  async play({ play }) {
    if (!(await play())) throw new Error('The game could not be started. The user sees why.');
    return 'Started.';
  },
};

function step<T>(editor: Editor, tool: string, action: (notes: string[]) => T): EditResult<T> {
  const title = CLAUDE_TOOLS.find((t) => t.name === tool)?.title ?? tool;
  return editAsStep(editor, title, action);
}

function report(text: string, { notes }: EditResult<unknown>): string {
  return notes.length === 0 ? text : `${text}\n\nNote:\n${notes.join('\n')}`;
}

const nameOf = (object: GameObject): string => `${object.name} [${object.id}]`;

function readObjects(editor: Editor, ids: unknown): GameObject[] {
  if (!Array.isArray(ids) || ids.length === 0) throw new Error('ids must be a list of ids.');
  return [...new Set(ids.map((id) => requireObject(editor, id)))];
}

function refuseRoot(editor: Editor, object: GameObject): void {
  if (!editor.isPrefabRoot(object)) return;
  throw new Error(`${object.name} is the root of the open prefab, which stays where it is.`);
}

/** The editor would ask the user, who may not be there. */
function refuseUnsavedPrefab(editor: Editor): void {
  if (!editor.focus?.dirty) return;
  throw new Error('The open prefab has unsaved changes. Save them, or ask the user what to do.');
}

function refuseUnsaved(editor: Editor): void {
  refuseUnsavedPrefab(editor);
  if (!editor.document.dirty) return;
  throw new Error('The open scene has unsaved changes. Ask the user whether to save them.');
}

function scenePath(path: unknown): string {
  const file = cleanPath(path);
  return file.endsWith(`.${SCENE_FILE_EXTENSION}`) ? file : `${file}.${SCENE_FILE_EXTENSION}`;
}

function checkNames(path: string): void {
  const problem = path === '' ? null : path.split('/').map(fileNameProblem).find(Boolean);
  if (problem) throw new Error(problem);
}

async function openScene({ editor, documents }: ToolContext, path: string): Promise<string> {
  await documents.openSceneFile(toProjectPath(path));
  if (openScenePath(editor) !== path) throw new Error(`Could not open ${path}. The user sees why.`);
  const objects =
    editor.scene.size === 0 ? 'It has no objects.' : outline(editor, editor.scene.roots);
  return `${describeDocument(editor)}\n\n${objects}`;
}
