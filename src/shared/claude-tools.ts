/**
 * The tools that Easel gives to Claude Code. The main process offers them; most run in the editor
 * UI (`ui/claude-tools.ts`), and some in the main process itself. After one that changes something,
 * the editor saves and forgets its undo history.
 */

import { OBJECT_ACTION_LABELS } from './object-actions';
import { LOOK_COLOR_NAMES, SCENE_ICONS } from './object-looks';

/** The name of the server that has the tools, which is a part of what Claude calls them. */
export const EASEL_SERVER = 'easel';
const PREFIX = `mcp__${EASEL_SERVER}__`;

/**
 * Asks the editor UI to save and to forget its undo history, after Claude changed something without
 * it, such as a script. Claude is not offered this.
 */
export const SAVE_AFTER_CHANGE = 'save_after_change';

/**
 * Asks the editor UI what is open and what is in the project, as JSON, for a message that the main
 * process sends itself. With `save` it saves what is open first. Claude is not offered this.
 */
export const DESCRIBE_EDITOR = 'describe_editor';

type Schema = Record<string, unknown>;

export interface ClaudeTool {
  name: string;
  /** What the chat calls it. */
  title: string;
  description: string;
  inputSchema: Schema;
  /** Runs in the main process, instead of the editor UI. */
  inMain?: true;
  /** Changes the scene or files of the project, so the editor saves after it. */
  changes?: true;
}

const text = (description: string): Schema => ({ type: 'string', description });
const list = (items: Schema, description: string): Schema => ({
  type: 'array',
  items,
  description,
});
const vector = (description: string): Schema => ({
  type: 'array',
  items: { type: 'number' },
  minItems: 3,
  maxItems: 3,
  description,
});
const input = (properties: Record<string, Schema> = {}, ...required: string[]): Schema => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});

const id = text('Id of an object.');
const ids = list({ type: 'string' }, 'Ids of objects.');

const component: Schema = {
  type: 'object',
  properties: {
    type: text(
      'Such as "mesh-renderer", "camera", "light", "script:playerController" or "inventory:container" of a package.',
    ),
  },
  required: ['type'],
  additionalProperties: true,
  description:
    'A component as in scene files. Fields that are left out get their default, or keep their value when the object has the component already. Scripts have { "type": "script:<name>", "enabled", "attributes": { … } }. Those of packages have their fields next to "type" and "enabled".',
};

const placement = {
  position: vector('Relative to the parent, in units.'),
  rotation: vector('Euler angles in degrees, relative to the parent.'),
  scale: vector('Relative to the parent.'),
};

/** Only for the editor: the game does not get these. */
const looks = {
  sceneIcon: {
    type: ['object', 'null'],
    properties: {
      icon: { type: 'string', enum: [...SCENE_ICONS] },
      color: { type: 'string', enum: [...LOOK_COLOR_NAMES] },
    },
    required: ['icon', 'color'],
    additionalProperties: false,
    description:
      'Marks the object in the Scene view of the editor, for objects that draw nothing, such as spawn points. "label" shows its name. Null for none.',
  },
  hierarchyColor: {
    type: ['string', 'null'],
    enum: [...LOOK_COLOR_NAMES, null],
    description:
      'Colors its row in the Hierarchy, and those of the objects inside it without a color of their own. Null for none.',
  },
};

const neverMoves: Schema = {
  type: 'boolean',
  description:
    'True if it never moves, with everything in it, so that the game draws it faster. False leaves an object out that is in a static one.',
};

const newObject: Schema = {
  type: 'object',
  properties: {
    name: text('Name in the Hierarchy. Default: that of the prefab, or GameObject.'),
    key: text(
      'Any name for this call. Component values in this call that are equal to it become the id of this object, for attributes that refer to it.',
    ),
    prefab: text(
      'Path of a prefab below public/, such as "prefabs/Enemy.prefab.json". Makes an instance; the other fields override it.',
    ),
    enabled: { type: 'boolean' },
    tags: list({ type: 'string' }, 'Labels that scripts find it by.'),
    static: neverMoves,
    ...looks,
    ...placement,
    components: list(component, 'Without the transform.'),
    children: {
      type: 'array',
      items: { type: 'object' },
      description: 'Objects inside of it, with these same fields.',
    },
  },
  additionalProperties: false,
};

const changedObject: Schema = {
  type: 'object',
  properties: {
    id,
    name: text('New name.'),
    enabled: { type: 'boolean' },
    tags: list({ type: 'string' }, 'Replaces all of its tags.'),
    static: neverMoves,
    ...looks,
    ...placement,
    components: list(component, 'Components to change, or to add if it does not have them.'),
    removeComponents: list({ type: 'string' }, 'Types of components to take away.'),
  },
  required: ['id'],
  additionalProperties: false,
};

/** The object actions that change objects. Aligning the view would only move what the user sees. */
export const PLACE_ACTIONS = Object.keys(OBJECT_ACTION_LABELS).filter(
  (action) => action !== 'view-to-object',
);

export const CLAUDE_TOOLS: readonly ClaudeTool[] = [
  {
    name: 'read_docs',
    title: 'Read the Easel docs',
    description:
      'Reads a page of the documentation of Easel. Without a page it lists the pages. Read the page about something before you use it for the first time: file formats, components and their fields, scripts and attribute tags, physics, UI, game settings, packages, editor features.',
    inputSchema: input({
      page: text('Such as "scene-format".'),
      section: text('Heading of a part of the page, such as "Attribute types".'),
      search: text('Returns only the sections of the page, or of all pages, that have this text.'),
    }),
    inMain: true,
  },
  {
    name: 'get_scene',
    title: 'Look at the scene',
    description:
      'The hierarchy of the open scene, or of the prefab that is open in prefab mode: names, ids, component types and prefabs, and the scene settings. It includes unsaved changes, which the file does not have.',
    inputSchema: input({ object: text('Id of an object, to get only what is inside of it.') }),
  },
  {
    name: 'get_objects',
    title: 'Look at objects',
    description:
      'The components of objects of the open scene or prefab. Fields that have their default are left out.',
    inputSchema: input({ ids }, 'ids'),
  },
  {
    name: 'get_project',
    title: 'Look at the project',
    description:
      'Lists what the project has. Paths are relative to public/, as components use them, apart from those of scripts.',
    inputSchema: input({
      kind: {
        type: 'string',
        enum: ['scenes', 'scripts', 'prefabs', 'assets', 'packages'],
        description: 'Default: all of them, shortened.',
      },
      search: text('Only what has this text in its path, name or type.'),
    }),
  },
  {
    name: 'get_component_types',
    title: 'Look up components',
    description:
      'The types of components there are. With types, every field of those with its default, and the attributes of scripts and fields of package components with their types and descriptions.',
    inputSchema: input({ types: list({ type: 'string' }, 'Such as ["light", "script:rotate"].') }),
  },
  {
    name: 'create_objects',
    title: 'Create objects',
    changes: true,
    description:
      'Adds objects, with components and children, to the open scene or prefab, and saves. Returns their ids.',
    inputSchema: input(
      {
        parent: text('Id of the object to put them in. Default: the top of the scene.'),
        objects: list(newObject, 'The objects.'),
      },
      'objects',
    ),
  },
  {
    name: 'create_ui',
    title: 'Create canvas UI',
    changes: true,
    description:
      'Adds a ready-made PlayCanvas UI object with what it needs. A screen stands in the 3D world like a sign; an overlay-screen covers the window, for a HUD, touch controls or a menu. The Vue interface in src/ui/ is the other way to make those.',
    inputSchema: input(
      {
        template: {
          type: 'string',
          enum: [
            'screen',
            'overlay-screen',
            'panel',
            'image',
            'text',
            'button',
            'group',
            'layout-group',
            'scroll-view',
          ],
        },
        parent: text(
          'Id of the object to put it in. Without a screen around it, one in the 3D world is made.',
        ),
      },
      'template',
    ),
  },
  {
    name: 'update_objects',
    title: 'Change objects',
    changes: true,
    description:
      'Changes names, transforms, tags and components of objects, and saves. Only the fields that are given change; a list or an object in a field is replaced as a whole, apart from the attributes of scripts.',
    inputSchema: input({ objects: list(changedObject, 'The changes.') }, 'objects'),
  },
  {
    name: 'move_objects',
    title: 'Move in the hierarchy',
    changes: true,
    description:
      'Puts objects into another parent, or in another order. They keep their place in the world.',
    inputSchema: input(
      {
        ids,
        parent: text('Id of the new parent. Default: the top of the scene.'),
        after: text('Id of the object in that parent to put them after. Default: the end.'),
      },
      'ids',
    ),
  },
  {
    name: 'place_objects',
    title: 'Place objects',
    changes: true,
    description:
      'Places objects like the Transform menu of the editor, and saves. Use it for what needs the Scene view or what objects draw, which you cannot read.',
    inputSchema: input(
      {
        ids,
        action: {
          type: 'string',
          enum: PLACE_ACTIONS,
          description:
            'set-to-view: put the last object where the Scene view camera is, looking the same way. move-to-view-center: move them to the middle of the view. drop-to-ground: set what they draw on height 0. snap-to-grid: round positions to the grid. move-to-active: move them to the last one. move-to-origin: move them to 0, 0, 0. reset-transform: default local transform.',
        },
      },
      'ids',
      'action',
    ),
  },
  {
    name: 'duplicate_objects',
    title: 'Duplicate objects',
    changes: true,
    description: 'Copies objects with their children, next to the originals. Returns the new ids.',
    inputSchema: input({ ids }, 'ids'),
  },
  {
    name: 'delete_objects',
    title: 'Delete objects',
    changes: true,
    description: 'Deletes objects with their children.',
    inputSchema: input({ ids }, 'ids'),
  },
  {
    name: 'select_objects',
    title: 'Select objects',
    description: 'Selects objects, to show the user what you mean.',
    inputSchema: input(
      { ids, frame: { type: 'boolean', description: 'Also move the Scene view to them.' } },
      'ids',
    ),
  },
  {
    name: 'create_prefab',
    title: 'Create a prefab',
    changes: true,
    description:
      'Saves an object with its children as a prefab named after it. The object becomes an instance.',
    inputSchema: input(
      { object: id, folder: text('Below public/. Default: "prefabs".') },
      'object',
    ),
  },
  {
    name: 'apply_to_prefab',
    title: 'Apply to the prefab',
    changes: true,
    description:
      'Writes everything that was changed on an instance into its prefab, and so into all other instances.',
    inputSchema: input({ object: text('Id of the instance.') }, 'object'),
  },
  {
    name: 'open_prefab',
    title: 'Open a prefab',
    description:
      'Opens a prefab in prefab mode. The other tools then see and change the prefab instead of the scene, and save it. Close it when you are done.',
    inputSchema: input({ path: text('Such as "prefabs/Enemy.prefab.json".') }, 'path'),
  },
  {
    name: 'close_prefab',
    title: 'Close the prefab',
    description: 'Leaves prefab mode, back to the scene.',
    inputSchema: input(),
  },
  {
    name: 'create_scene',
    title: 'Create a scene',
    changes: true,
    description: 'Writes a new, empty scene and opens it. It has no camera or light yet.',
    inputSchema: input(
      {
        path: text('Such as "scenes/Level 2.scene.json", below public/.'),
        open: { type: 'boolean', description: 'Default: true.' },
      },
      'path',
    ),
  },
  {
    name: 'open_scene',
    title: 'Open a scene',
    description: 'Opens a scene of the project. The open one must not have unsaved changes.',
    inputSchema: input({ path: text('Such as "scenes/Main.scene.json", below public/.') }, 'path'),
  },
  {
    name: 'save',
    title: 'Save',
    changes: true,
    description:
      'Saves the open scene, or the open prefab in prefab mode. The tools that change something save by themselves, so this is for changes of the user.',
    inputSchema: input(),
  },
  {
    name: 'update_scene_settings',
    title: 'Change the scene settings',
    changes: true,
    description:
      'Changes gravity, ambient light, fog, sky, tone mapping and the like of the open scene. get_scene shows the fields.',
    inputSchema: input(
      { settings: { type: 'object', description: 'The fields to change.' } },
      'settings',
    ),
  },
  {
    name: 'play',
    title: 'Play the scene',
    description:
      'Starts the open scene in a Play window, with unsaved changes, waits, and returns what the game printed: errors, warnings and logs, with the script they come from.',
    inputSchema: input({
      seconds: {
        type: 'number',
        minimum: 1,
        maximum: 60,
        description: 'How long to let it run before reading. Default: 5.',
      },
    }),
    inMain: true,
  },
  {
    name: 'read_console',
    title: 'Read the console',
    description:
      'What the games in the open Play windows and in the Game tab of the editor have printed so far.',
    inputSchema: input(),
    inMain: true,
  },
  {
    name: 'stop_play',
    title: 'Stop playing',
    description: 'Closes the Play windows that you opened.',
    inputSchema: input(),
    inMain: true,
  },
  {
    name: 'add_package',
    title: 'Add a package',
    description:
      'Asks the user to add a package to the project, and does not wait for the answer. The tools and docs of a package are there from their next message on.',
    inputSchema: input({ url: text('The https address of its Git repository.') }, 'url'),
  },
];

/** Whether Claude calls a tool of Easel or of a package by this name. */
export function isEaselTool(name: string): boolean {
  return name.startsWith(PREFIX);
}

/** The tool of Easel that Claude calls by this name. Undefined for all others. */
export function findEaselTool(name: string): ClaudeTool | undefined {
  return findTool(CLAUDE_TOOLS, name);
}

/** The one of these tools that Claude calls by this name. */
export function findTool<T extends { name: string }>(
  tools: readonly T[],
  name: string,
): T | undefined {
  if (!isEaselTool(name)) return undefined;
  return tools.find((tool) => tool.name === name.slice(PREFIX.length));
}
