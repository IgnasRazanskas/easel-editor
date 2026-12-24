/** What Claude is told about the editor with each message, and what its tools list. */

import { usableComponentTypes } from '../../../shared/component-types';
import { SCENE_FILE_EXTENSION } from '../../../shared/ipc';
import { packageTitle } from '../../../shared/packages';
import { isInPackages, PREFAB_FILE_EXTENSION } from '../../../shared/project';
import type { Editor } from '../core/editor';
import { outline, summarize } from '../core/scene-edits';

const MAX_OBJECTS = 60;
const MAX_SELECTED = 10;
/** How much of each list is told without being asked. */
const MAX_LISTED = 40;
/** How much a tool lists. */
const MAX_FOUND = 300;

export const PROJECT_LISTS = ['scenes', 'scripts', 'prefabs', 'assets', 'packages'] as const;
export type ProjectList = (typeof PROJECT_LISTS)[number];

/** The open scene and the selection, at the moment a message is sent. */
export function describeEditor(editor: Editor): string {
  const { scene, selection, focus } = editor;
  const lines = [describeDocument(editor)];
  const what = focus ? 'Objects of the open prefab' : 'Objects of the open scene';
  lines.push(
    scene.size === 0
      ? `${what}: none`
      : `${what} (name [id] components):\n${outline(editor, scene.roots, MAX_OBJECTS)}`,
  );
  const selected = selection.slice(-MAX_SELECTED).map((object) => summarize(editor, object));
  const more = selection.length - selected.length;
  if (more > 0) selected.push(`… and ${more} more`);
  lines.push(selected.length > 0 ? `Selected:\n${selected.join('\n')}` : 'Selected: nothing');
  return lines.join('\n');
}

/** Which scene is open, and which prefab in its place. */
export function describeDocument(editor: Editor): string {
  const { path, name, dirty } = editor.document;
  const file = path === null ? `${name}, which has no file yet` : openScenePath(editor);
  const lines = [`Open scene: ${file}${dirty ? ' (has unsaved changes)' : ''}`];
  if (editor.focus) {
    const prefab = editor.prefabs.focused()?.path ?? editor.focus.root.name;
    const state = editor.focus.dirty ? ' (has unsaved changes)' : '';
    lines.push(`Prefab mode: ${prefab}${state} is shown and edited in place of the scene.`);
  }
  return lines.join('\n');
}

/** In a few words what {@link describeEditor} is about, for the user. */
export function labelEditor(editor: Editor): string {
  const { selection, focus } = editor;
  const document = focus?.root.name ?? editor.document.name;
  if (selection.length === 0) return document;
  const selected = selection.length === 1 ? selection[0]!.name : `${selection.length} objects`;
  return `${document} · ${selected}`;
}

/** The path of the open scene below `public`, or as it is on disk if it is elsewhere. */
export function openScenePath(editor: Editor): string | null {
  const path = editor.document.path?.replaceAll('\\', '/') ?? null;
  if (path === null) return null;
  const known = listProject(editor, 'scenes');
  return (
    known.find((scene) => path.toLowerCase().endsWith(`/public/${scene}`.toLowerCase())) ?? path
  );
}

/** What is in the project, shortened: a tool lists the rest. */
export function describeProject(editor: Editor): string {
  return PROJECT_LISTS.map((kind) => {
    const all = listProject(editor, kind);
    if (all.length === 0) return `${LABELS[kind]}: none`;
    const shown = all.slice(0, MAX_LISTED).map((line) => `- ${line}`);
    if (all.length > shown.length) {
      shown.push(`… and ${all.length - shown.length} more, see the tool get_project`);
    }
    return `${LABELS[kind]}:\n${shown.join('\n')}`;
  }).join('\n');
}

const LABELS: Record<ProjectList, string> = {
  scenes: 'Scenes, below public/',
  scripts: 'Scripts (component type, file, attributes)',
  prefabs: 'Prefabs, below public/',
  assets: 'Assets, below public/',
  packages: 'Linked packages',
};

/** Lists what the project has of something, with only what has the text in it. */
export function findInProject(
  editor: Editor,
  kinds: readonly ProjectList[],
  search: string,
): string {
  const text = search.toLowerCase();
  return kinds
    .map((kind) => {
      const found = listProject(editor, kind).filter((line) => line.toLowerCase().includes(text));
      const shown = found.slice(0, MAX_FOUND);
      if (found.length > shown.length) shown.push(`… and ${found.length - shown.length} more`);
      return `${LABELS[kind]}: ${found.length === 0 ? 'none' : `\n${shown.join('\n')}`}`;
    })
    .join('\n\n');
}

const isScenePath = (path: string): boolean => path.endsWith(`.${SCENE_FILE_EXTENSION}`);

function listProject({ library }: Editor, kind: ProjectList): string[] {
  switch (kind) {
    case 'scenes':
      return library.files.map((file) => file.path).filter(isScenePath);
    case 'scripts':
      return library.scripts.map(({ name, path, attributes }) => {
        const list = attributes
          .map(
            (a) => `${a.name}: ${a.type}${a.array ? '[]' : ''}${a.required ? ' (required)' : ''}`,
          )
          .join(', ');
        return `script:${name} ${path}${list ? ` (${list})` : ''}`;
      });
    case 'prefabs':
      return library.prefabs.all.map((prefab) => prefab.path);
    case 'assets':
      return library.assets
        .filter(({ path }) => !path.endsWith(`.${PREFAB_FILE_EXTENSION}`) && !isScenePath(path))
        .map(({ path, type }) => {
          const tags = library.tagsOf(path);
          return `${path} (${type}${tags.length > 0 ? `; tags ${tags.join(', ')}` : ''})`;
        })
        .sort((a, b) => Number(isInPackages(a)) - Number(isInPackages(b)) || a.localeCompare(b));
    case 'packages':
      return library.packages
        .filter((p) => p.linked)
        .map((p) => {
          const about = [packageTitle(p), p.info?.description].filter((t) => t && t !== p.name);
          const isVersion = p.url !== undefined;
          const note = !p.available
            ? ' (not on this computer)'
            : isVersion
              ? ' (downloaded version, read-only)'
              : '';
          const types = usableComponentTypes([p]).map(({ type }) => type);
          if (types.length > 0) about.push(`Adds the components ${types.join(', ')}`);
          return `${p.name}${about.length > 0 ? `: ${about.join('. ')}` : ''}${note}`;
        });
  }
}
