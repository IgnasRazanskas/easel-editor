import { isAnimGraphPath, type AnimGraph } from '../../../shared/anim-graph';
import { isSpritePath } from '../../../shared/sprites';
import { SCENE_FILE_EXTENSION } from '../../../shared/ipc';

import { isMaterialPath } from '../../../shared/materials';
import { isPostProcessingPath } from '../../../shared/post-processing';
import type { MeshInfo } from '../../../shared/models/mesh-info';
import { isClipPath } from '../../../shared/models/model-files';
import { packageTitle, type LocalPackage } from '../../../shared/packages';
import {
  isInScripts,
  PACKAGES_FOLDER,
  toProjectPath,
  type FileInfo,
} from '../../../shared/project';
import { commonTags } from '../../../shared/tags';
import type { ScriptAttribute, ScriptInfo } from '../../../shared/scripts';
import { isFontPath } from '../../../shared/font-settings';
import { isImagePath } from '../../../shared/texture-settings';
import { getComponentDefinition } from '../core/components/registry';
import { scriptNameFromType } from '../core/components/script';
import { TransformComponent } from '../core/components/transform';
import type { Editor } from '../core/editor';
import { labelFromName } from '../core/naming';
import type { Prefab } from '../core/prefabs/prefab';
import type { ProjectLibrary } from '../core/project-library';
import { clipEventFields } from './clip-events';
import { h } from './dom';
import { fieldRow, type Field } from './fields';
import { fontFields } from './font-fields';
import { icon, meshIcon } from './icons';
import { materialFields } from './material-fields';
import type { OpenClip } from './open-clip';
import { packageThumbnail } from './package-images';
import { postProcessingFields } from './post-processing-fields';
import type { FileActions } from './project-controller';
import { tagEditor } from './tag-editor';
import { textureFields } from './texture-fields';
import {
  countContents,
  easelFile,
  outermost,
  type ProjectEntry,
  type ProjectFolder,
} from './project-entries';

/** A label with its value, and what to show when hovering them. */
export type Row = [label: string, value: string | HTMLElement, tip?: string];

const BUILT_IN_NOTE = 'Comes with the editor. You can use it, but not change it.';

const ASSET_TYPE_NAMES: Readonly<Record<string, string>> = {
  texture: 'Texture',
  container: 'Model',
  audio: 'Audio',
  css: 'Stylesheet',
  font: 'Font',
  html: 'HTML',
  json: 'JSON',
  text: 'Text',
  shader: 'Shader',
  gsplat: 'Gaussian splat',
};

/** The icon for something in the Project panel. */
export function entryIcon(entry: ProjectEntry): SVGSVGElement {
  switch (entry.kind) {
    case 'folder':
      return icon('folder');
    case 'file': {
      const name = isImagePath(entry.path) ? 'image' : 'file';
      return icon(easelFile(entry.path)?.icon ?? name);
    }
    case 'prefab':
      return icon(entry.prefab.base === null ? 'prefab' : 'prefabVariant');
    case 'script':
      return icon('script');
    case 'mesh':
      return meshIcon(entry.mesh.primitive);
    case 'piece':
      return icon('image');
  }
}

export interface ProjectDetails {
  elements: HTMLElement[];
  /** What among them has to be refreshed when a material or setting changes, or is saved. */
  fields: readonly Field[];
}

const GAME_NOTE = 'Changes are only for the game that is playing. They are gone after you stop it.';
const STOP_NOTE = 'Stop the game to change the tags and settings of files.';

/**
 * Describes what is selected in the Project panel, or the open folder if nothing is. Materials and
 * images can be edited there. While a game runs in the editor, only what can be tried out in it can.
 * @param editor The one whose objects the Inspector shows.
 * @param preview What shows the one selected thing, above its type.
 * @param clip The moment at which the preview shows an animation clip.
 */
export function projectDetails(
  editor: Editor,
  open: ProjectFolder,
  selected: readonly ProjectEntry[],
  files?: Pick<FileActions, 'saveAssets'>,
  preview?: HTMLElement,
  clip?: OpenClip,
): ProjectDetails {
  const { library, isGame } = editor;
  const [first] = selected;
  if (!first) return { elements: folderDetails(library, open), fields: [] };
  const tags = isGame || !files ? [] : tagsRow(editor, selected);
  const savable = selected.flatMap((entry) => taggablePath(entry) ?? []);
  const canSave = files && !isGame && savable.length === selected.length;
  const saving = canSave ? [saveBar(editor, savable, files)] : [];
  const [heading, ...rest] =
    selected.length > 1
      ? severalDetails(library, selected)
      : [title(entryTitle(library, first), entryIcon(first)), ...entryDetails(library, first)];
  const fields = files ? editableFields(editor, selected, clip) : [];
  const metadata =
    selected.length === 1 && first.kind === 'file' ? metadataRows(library, first.path) : [];
  const elements = [
    ...(heading ? [heading] : []),
    ...saving.map(({ element }) => element),
    ...tags,
    ...(preview ? [preview] : []),
    ...rest,
  ];
  if (files && isGame) {
    const hasSettings = selected.every((entry) => taggablePath(entry) !== null);
    if (fields.length > 0) elements.push(note(GAME_NOTE));
    else if (hasSettings) elements.push(note(STOP_NOTE));
  }
  if (files && !isGame) {
    const assets = new Set(library.assets.map((asset) => asset.path));
    const paths = selected.flatMap((entry) => {
      const path = taggablePath(entry);
      return path && assets.has(path) ? [path] : [];
    });
    if (paths.length === selected.length) {
      const input = h('input', {
        class: 'checkbox',
        attrs: { type: 'checkbox', 'aria-label': 'Preload' },
      });
      const marked = paths.filter((path) => library.game.preload.includes(path)).length;
      input.checked = marked === paths.length;
      input.indeterminate = marked > 0 && !input.checked;
      input.addEventListener('change', () =>
        library.setPreload(paths, input.checked, editor.history),
      );
      elements.push(fieldRow('Preload', input));
    }
  }
  if (fields.length > 0) {
    const attrs = { role: 'group', 'aria-label': 'Settings' };
    elements.push(h('div', { class: 'details-fields', attrs }, ...fields.map((f) => f.element)));
  }
  if (metadata.length > 0) elements.push(rows(metadata));
  return { elements, fields: [...saving, ...fields] };
}

/**
 * Saves the changes of the selected files, or takes them back. It is there without changes too, so
 * that the fields below stay in their place when the first one is made.
 */
function saveBar(
  { library, history }: Editor,
  paths: readonly string[],
  files: Pick<FileActions, 'saveAssets'>,
): Field {
  const status = h('span', { class: 'save-status' });
  const action = (text: string, title: string, run: () => void): HTMLButtonElement => {
    const button = h('button', { text, title, attrs: { type: 'button' } });
    button.addEventListener('click', run);
    return button;
  };
  const revert = action('Revert', 'Go back to what is saved', () => library.revert(paths, history));
  const save = action(
    'Save',
    'Save only what is selected. Ctrl+S saves all files and the scene.',
    () => void files.saveAssets(paths),
  );
  const refresh = (): void => {
    const isUnsaved = paths.some((path) => library.unsaved.has(path));
    status.textContent = isUnsaved ? 'Unsaved changes' : 'Saved';
    status.classList.toggle('unsaved', isUnsaved);
    revert.disabled = save.disabled = !isUnsaved;
  };
  refresh();
  const attrs = { role: 'group', 'aria-label': 'Changes' };
  return { element: h('div', { class: 'save-bar', attrs }, status, revert, save), refresh };
}

/**
 * The fields of the selected materials, profiles or images, if it is only one of these kinds, or of one
 * animation clip.
 */
function editableFields(
  editor: Editor,
  selected: readonly ProjectEntry[],
  clip: OpenClip | undefined,
): Field[] {
  const { library } = editor;
  const paths = selected.flatMap((entry) => (entry.kind === 'file' ? [entry.path] : []));
  if (paths.length < selected.length || paths.some(isInScripts)) return [];
  if (paths.every((path) => library.materials.get(path))) return materialFields(editor, paths);
  if (paths.every((path) => library.postProcessing.get(path)))
    return postProcessingFields(editor, paths);
  if (editor.isGame) return [];
  const [path, ...others] = paths;
  if (clip && path && others.length === 0 && isClipPath(path)) {
    return clipEventFields(editor, path, clip);
  }
  if (paths.every(isFontPath)) return fontFields(editor, paths);
  return paths.every(isImagePath) ? textureFields(editor, paths) : [];
}

/** The path of what can have tags: files that the game loads, which are not scenes. */
function taggablePath(entry: ProjectEntry): string | null {
  if (entry.kind === 'prefab') return entry.prefab.path;
  if (entry.kind !== 'file' || isInScripts(entry.path)) return null;
  return entry.path.endsWith(`.${SCENE_FILE_EXTENSION}`) ? null : entry.path;
}

/**
 * The tags of the selected files, which can be changed. With several selected, it shows the tags
 * they all have, and what is added goes to all of them. Nothing if one of them cannot have tags.
 */
function tagsRow({ library, history }: Editor, selected: readonly ProjectEntry[]): HTMLElement[] {
  const paths = selected.map(taggablePath);
  if (paths.length === 0 || paths.some((path) => path === null)) return [];
  const targets = paths.filter((path) => path !== null);
  const change = (edit: (tags: readonly string[]) => readonly string[]): void =>
    library.changeAssetTags(targets, edit, history);
  const field = tagEditor({
    label: 'Tags',
    tags: () => commonTags(targets.map((path) => library.tagsOf(path))),
    add: (added) => change((tags) => [...tags, ...added]),
    remove: (tag) => change((tags) => tags.filter((t) => t !== tag)),
  });
  const row = fieldRow('Tags', field.element);
  row.classList.add('tags-row');
  return [row];
}

function entryDetails(library: ProjectLibrary, entry: ProjectEntry): HTMLElement[] {
  switch (entry.kind) {
    case 'folder':
      return pathDetails(library, entry.path);
    case 'file': {
      const type = fileType(library, entry.path);
      const list: Row[] = [['Type', type]];
      const mesh = library.findMesh(entry.path);
      const graph = library.animGraphs.get(entry.path);
      const sprite = library.sprites.get(entry.path);
      if (sprite) list.push(['Texture', sprite.texture], ['Frames', String(sprite.frames.length)]);
      if (mesh) list.push(...aboutMesh(mesh));
      if (graph) list.push(...aboutAnimGraph(graph));
      const isBroken =
        (isSpritePath(entry.path) && !sprite) ||
        (isMaterialPath(entry.path) && !library.materials.get(entry.path)) ||
        (isPostProcessingPath(entry.path) && !library.postProcessing.get(entry.path)) ||
        (isAnimGraphPath(entry.path) && !graph);
      const problem = `This file is not a valid ${type.toLowerCase()}, so it is not used.`;
      return [
        rows(list),
        ...(isBroken ? [note(problem)] : []),
        ...(graph || sprite ? [note('Double-click it in the Project panel to edit it.')] : []),
      ];
    }
    case 'prefab':
      return prefabDetails(library, entry.prefab);
    case 'script':
      return scriptDetails(library, entry.scripts);
    case 'mesh':
      return [rows([['Type', 'Built-in mesh']]), note(BUILT_IN_NOTE)];
    case 'piece':
      return []; // only in windows that choose something, which have no details
  }
}

function folderDetails(library: ProjectLibrary, folder: ProjectFolder): HTMLElement[] {
  if (folder.path !== null) {
    const item = findPackage(library, folder.path);
    const heading = title(item ? packageTitle(item) : folder.name, icon('folder'));
    return [heading, ...pathDetails(library, folder.path)];
  }
  const meshes = plural(folder.entries().length, 'mesh');
  const heading = title(folder.name, icon('folder'));
  return [heading, rows([['Contains', meshes]]), note(BUILT_IN_NOTE)];
}

function entryTitle(library: ProjectLibrary, entry: ProjectEntry): string {
  const item = entry.kind === 'folder' ? findPackage(library, entry.path) : undefined;
  return item ? packageTitle(item) : entry.name;
}

/** The package whose own folder this is. Nothing for the folders inside of it. */
function findPackage(library: ProjectLibrary, path: string): LocalPackage | undefined {
  return library.packages.find(({ name }) => path === `${PACKAGES_FOLDER}/${name}`);
}

/** What a package says about itself, and what is known of any folder. */
function packageDetails(item: LocalPackage, contents: readonly Row[]): HTMLElement[] {
  const { name, folder, info } = item;
  const image = packageThumbnail(item);
  const list: Row[] = [
    ['Type', 'Package'],
    ['Name in code', name],
  ];
  if (info?.version) list.push(['Version', info.version]);
  if (info?.author) list.push(['Author', info.author]);
  list.push(...contents);
  if (folder) list.push(['Folder', folder, folder]);
  const hint = info
    ? 'To change this text, edit package.json in the folder of the package.'
    : 'To describe it here, add package.json with displayName, description, version and author to the folder of the package.';
  return [
    ...(image ? [image] : []),
    ...(info?.description
      ? [h('p', { class: 'details-description', text: info.description })]
      : []),
    rows(list),
    note(hint),
  ];
}

function pathDetails(library: ProjectLibrary, path: string): HTMLElement[] {
  const { folders, files, size } = countContents(library, [path]);
  const contents = [
    ...(folders > 0 ? [plural(folders, 'folder')] : []),
    ...(files > 0 ? [plural(files, 'file')] : []),
  ];
  const list: Row[] = [
    ['Contains', contents.join(', ') || 'Nothing'],
    ['Size', formatSize(size)],
  ];
  const item = findPackage(library, path);
  if (item) return packageDetails(item, list);
  return [rows([['Type', 'Folder'], ...list, location(toProjectPath(path))])];
}

function severalDetails(library: ProjectLibrary, selected: readonly ProjectEntry[]): HTMLElement[] {
  const heading = title(`${selected.length} selected`);
  // Search results can have a folder and something in it, which must not be counted twice.
  const paths = outermost(selected.flatMap((entry) => ('path' in entry ? [entry.path] : [])));
  if (paths.length === 0) return [heading];
  const { folders, files, size } = countContents(library, paths);
  const isCounted = (entry: ProjectEntry): boolean =>
    entry.kind === 'folder' && paths.includes(entry.path);
  const all = folders + selected.filter(isCounted).length;
  const list: Row[] = [
    ['Files', String(files)],
    ['Size', formatSize(size)],
  ];
  if (all > 0) list.unshift(['Folders', String(all)]);
  return [heading, rows(list)];
}

function prefabDetails(library: ProjectLibrary, prefab: Prefab): HTMLElement[] {
  const types = new Set(prefab.objects.flatMap((o) => o.components.map((c) => c.type)));
  types.delete(TransformComponent.type); // every object has one
  const list: Row[] = [
    ['Type', prefab.base === null ? 'Prefab' : 'Prefab variant'],
    ...aboutAsset(library, prefab.path),
    ['Objects', String(prefab.objects.length)],
  ];
  if (prefab.base !== null) {
    list.splice(1, 0, ['Variant of', library.prefabs.find(prefab.base)?.name ?? 'Missing prefab']);
  }
  if (types.size > 0) list.push(['Components', [...types].map(componentName).join(', ')]);
  return [rows(list)];
}

/** A file, and the scripts in it under the names they have as components. */
function scriptDetails(library: ProjectLibrary, scripts: readonly ScriptInfo[]): HTMLElement[] {
  const path = scripts[0]?.path ?? '';
  return [
    rows([['Type', 'Script'], ...about(library.findScriptFile(path), path)]),
    ...scripts.flatMap(({ name, attributes }) => {
      const list = attributes.map(attributeRow);
      if (list.length === 0) list.push(['Attributes', 'None']);
      const heading = h('div', { class: 'details-heading', text: labelFromName(name) });
      return [heading, rows([['Name in code', name], ...list])];
    }),
  ];
}

function attributeRow(attribute: ScriptAttribute): Row {
  const type = attribute.type + (attribute.array ? ' list' : '');
  const value = attribute.default === null ? '' : JSON.stringify(attribute.default);
  const isEmpty = value === '' || value === '""' || value === '[]' || value === '{}';
  // `Entity, required` or `Number, required, 5`: the type, then whether the script needs a value.
  const parts = [type, ...(attribute.required ? ['required'] : []), ...(isEmpty ? [] : [value])];
  return [
    attribute.title ?? labelFromName(attribute.name),
    parts.join(', '),
    attribute.description,
  ];
}

function componentName(type: string): string {
  const script = scriptNameFromType(type);
  return script === null
    ? (getComponentDefinition(type)?.displayName ?? type)
    : labelFromName(script);
}

/** `Texture (PNG)`. */
function fileType(library: ProjectLibrary, path: string): string {
  const own = easelFile(path);
  if (own) return own.type;
  const asset = library.assets.find((a) => a.path === path);
  const isScript = /\.(?:[cm]?[jt]s|[jt]sx)$/i.test(path);
  const type = isScript ? 'Code' : ASSET_TYPE_NAMES[asset?.type ?? ''];
  const extension = /[^/]\.([^./]+)$/.exec(path)?.[1]?.toUpperCase();
  if (!extension || extension === type) return type ?? 'File';
  return `${type ?? 'File'} (${extension})`;
}

// --- Parts of the details ----------------------------------------------------------------------

function aboutAsset(library: ProjectLibrary, path: string): Row[] {
  const file = library.files.find((f) => f.path === path);
  return about(file, toProjectPath(path));
}

function metadataRows(library: ProjectLibrary, path: string): Row[] {
  return aboutAsset(library, path);
}

function aboutMesh({ slots, bones, bounds }: MeshInfo): Row[] {
  const list: Row[] = [];
  if (bounds) {
    const size = bounds.halfExtents.map((half) => Number((2 * half).toPrecision(3)));
    list.push(['Dimensions', size.join(' × '), 'Width, height and depth, in units']);
  }
  list.push(['Material slots', slots.join(', ')]);
  if (bones.length > 0) list.push(['Bones', String(bones.length), bones.join(', ')]);
  return list;
}

function aboutAnimGraph({ states, layers, parameters }: Readonly<AnimGraph>): Row[] {
  const list = (names: readonly string[]): string => names.join(', ') || 'None';
  return [
    ['States', list(states.map((state) => state.name))],
    ...(layers.length > 0 ? [['Layers', list(layers.map((layer) => layer.name))] as Row] : []),
    ['Parameters', list(Object.keys(parameters))],
  ];
}

/** @param path Where the file is, relative to the project. */
function about(file: FileInfo | undefined, path: string): Row[] {
  if (!file) return [location(path)];
  return [
    ['Size', formatSize(file.size), `${file.size.toLocaleString()} bytes`],
    [
      'Modified',
      new Date(file.modified).toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }),
    ],
    location(path),
  ];
}

function location(path: string): Row {
  const text = path.replace(/\/$/, '');
  return ['Location', text, text];
}

/** Looks like the header of an object. */
function title(text: string, image?: SVGSVGElement): HTMLElement {
  const name = h('div', { class: 'details-title', text, title: text });
  return h('div', { class: 'inspector-header' }, image, name);
}

function note(text: string): HTMLElement {
  return h('div', { class: 'details-note', text });
}

export function rows(list: readonly Row[]): HTMLElement {
  const cells = list.flatMap(([label, value, tip]) => [
    h('dt', { text: label, title: tip }),
    h('dd', { title: tip }, value),
  ]);
  return h('dl', { class: 'details-rows' }, ...cells);
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : noun.endsWith('sh') ? 'es' : 's'}`;
}

/** `1536` → `1.5 KB`. */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return plural(bytes, 'byte');
  let size = bytes;
  let unit = '';
  for (unit of ['KB', 'MB', 'GB']) {
    size /= 1024;
    // Not 1024 either, which is what 1023.9 would be rounded to.
    if (size < 1023.5) break;
  }
  return `${size < 10 ? Number(size.toFixed(1)) : Math.round(size)} ${unit}`;
}
