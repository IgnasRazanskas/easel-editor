import { sceneSettings } from '../../../main/projects/template/src/easel/lighting.js';
import { asRecord } from '../../../shared/records';
import {
  compareScenes,
  type ObjectChange,
  type PropertyChange,
} from '../../../shared/scene-versions/compare';
import { mergeScenes, type MergeConflict, type Side } from '../../../shared/scene-versions/merge';
import {
  isPrefab,
  parseSavedScene,
  type SavedScene,
} from '../../../shared/scene-versions/saved-scene';
import type { ConflictVersions, DiffLine, FileComparison } from '../../../shared/version-control';
import { getComponentDefinition, withDefaults } from '../core/components/registry';
import { labelFromName } from '../core/naming';
import { formatNumber, h } from './dom';
import { button } from './settings-dialog';

/** Longer values are cut off. All of it is in the tooltip. */
const MAX_VALUE_LENGTH = 120;

/** What a file is called in the version of each side: the names of the branches. */
export type SideNames = Record<Side, string>;

/** How a conflict was settled. Without contents or a side, the file is right as it is on disk. */
export type Resolution =
  { contents: string; warnings: string[] } | { side: Side; warnings?: undefined } | null;

// --- Two versions of a file ------------------------------------------------------------------------

export function comparisonView(comparison: FileComparison): HTMLElement {
  if (comparison.kind === 'binary') {
    const text = 'This file is not text, or too large, so its changes cannot be shown.';
    return h('p', { class: 'empty-state', text });
  }
  if (comparison.kind === 'text') return linesView(comparison.lines);
  const [before, after] = [comparison.before, comparison.after].map((text) =>
    text === null ? null : parseSavedScene(text),
  );
  // A file that someone broke can still be looked at as text.
  const isBroken = [before, after].some((scene, i) => {
    return !scene && [comparison.before, comparison.after][i] !== null;
  });
  if (isBroken) {
    const text = 'One of the versions is not a valid file of Easel, so they are compared as text.';
    return h('div', {}, h('p', { class: 'empty-state', text }), linesView(comparison.lines));
  }
  const { scene, objects } = compareScenes(
    before ? inFull(before) : null,
    after ? inFull(after) : null,
  );
  const nameOf = objectNames([after, before]);
  const isEmpty = scene.length === 0 && objects.length === 0;
  const text = h('details', { class: 'version-raw' }, h('summary', { text: 'Show as text' }));
  // Only made if someone asks for it, since it can be long.
  text.addEventListener('toggle', () => text.append(linesView(comparison.lines)), { once: true });
  return h(
    'div',
    {},
    isEmpty && h('p', { class: 'empty-state', text: 'Nothing changed in its objects.' }),
    h(
      'ul',
      { class: 'version-objects' },
      scene.length > 0 && h('li', {}, h('strong', { text: 'Scene' }), changesTable(scene, nameOf)),
      ...objects.map((object) => objectView(object, nameOf)),
    ),
    text,
  );
}

/**
 * A scene with the defaults that its file leaves out. The editor writes them all when it saves a
 * file that was made without it, which is no change to anyone.
 */
function inFull(scene: SavedScene): SavedScene {
  const objects = scene.objects.map((object) => ({
    ...object,
    components: object.components.map((data) => ({ ...withDefaults(data), ...data })),
  }));
  if (isPrefab(scene)) return { ...scene, objects };
  return { ...scene, objects, settings: { ...sceneSettings(), ...asRecord(scene['settings']) } };
}

function objectView({ kind, path, inside, changes }: ObjectChange, nameOf: NameOf): HTMLElement {
  const label = { added: 'Added', removed: 'Removed', changed: 'Changed' }[kind];
  const more = inside === 1 ? 'with 1 object in it' : `with ${inside} objects in it`;
  return h(
    'li',
    { dataset: { kind } },
    objectPath(path),
    h('span', { class: `version-kind ${kind}`, text: label }),
    inside > 0 && h('span', { class: 'dim', text: more }),
    changes.length > 0 && changesTable(changes, nameOf),
  );
}

/** The name of an object after those of what it is inside. */
function objectPath(path: readonly string[]): HTMLElement {
  const parents = path.slice(0, -1).map((name) => `${name} / `);
  return h(
    'span',
    { class: 'version-path' },
    parents.length > 0 && h('span', { class: 'dim', text: parents.join('') }),
    h('strong', { text: path.at(-1) ?? 'Scene' }),
  );
}

function changesTable(changes: readonly PropertyChange[], nameOf: NameOf): HTMLElement {
  const rows = changes.map((change) => {
    const { component, property, before, after } = change;
    if (property === null) {
      const text = before === undefined ? 'Added' : 'Removed';
      const kind = text.toLowerCase();
      return h(
        'tr',
        {},
        h('th', { text: componentName(component), attrs: { scope: 'row' } }),
        h('td', { attrs: { colspan: '3' } }, h('span', { class: `version-kind ${kind}`, text })),
      );
    }
    return h(
      'tr',
      {},
      h('th', { text: propertyName(change), attrs: { scope: 'row' } }),
      h('td', { class: 'before' }, valueView(before, nameOf)),
      h('td', { class: 'dim', text: '→', attrs: { 'aria-label': 'changed to' } }),
      h('td', { class: 'after' }, valueView(after, nameOf)),
    );
  });
  return h('table', {}, h('tbody', {}, ...rows));
}

const SIGNS: Record<DiffLine['kind'], string> = { same: ' ', added: '+', removed: '-', gap: '⋯' };

function linesView(lines: readonly DiffLine[]): HTMLElement {
  if (lines.length === 0) return h('p', { class: 'empty-state', text: 'No line changed.' });
  const list = lines.map(({ kind, text }) =>
    h('span', { class: kind, text: `${SIGNS[kind]} ${text}\n` }),
  );
  return h('pre', { class: 'version-lines', attrs: { tabindex: '0' } }, ...list);
}

// --- Names and values ------------------------------------------------------------------------------

/** The name of an object of either version, by its id. */
type NameOf = (id: string) => string | undefined;

function objectNames(scenes: readonly (SavedScene | null | undefined)[]): NameOf {
  const names = new Map<string, string>();
  for (const scene of scenes) {
    for (const { id, name } of scene?.objects ?? []) if (!names.has(id)) names.set(id, name);
  }
  return (id) => names.get(id);
}

function componentName(type: string | null): string {
  return type === null ? '' : (getComponentDefinition(type)?.displayName ?? type);
}

function propertyName(change: Pick<PropertyChange, 'component' | 'property'>): string {
  const { component, property } = change;
  const name =
    property === 'children'
      ? 'Order of Objects'
      : labelFromName((property ?? '').replace(/^(attributes|settings)\./, ''));
  return [componentName(component), name].filter(Boolean).join(' › ');
}

function valueView(value: unknown, nameOf: NameOf): HTMLElement {
  const text = valueText(value, nameOf);
  if (text.length <= MAX_VALUE_LENGTH) return h('span', { text });
  return h('span', { text: `${text.slice(0, MAX_VALUE_LENGTH)}…`, title: text });
}

function valueText(value: unknown, nameOf: NameOf): string {
  if (value === undefined) return 'Default';
  if (value === null) return 'None';
  if (value === '') return 'Empty';
  if (typeof value === 'boolean') return value ? 'On' : 'Off';
  if (typeof value === 'number') return formatNumber(value);
  if (typeof value === 'string') return nameOf(value) ?? value;
  if (Array.isArray(value)) {
    return value.length === 0 ? 'Empty' : value.map((item) => valueText(item, nameOf)).join(', ');
  }
  const parts = Object.entries(value).map(([key, item]) => `${key}: ${valueText(item, nameOf)}`);
  return `{ ${parts.join(', ')} }`;
}

// --- Conflicts -------------------------------------------------------------------------------------

/** Lets the user decide about a file that both branches changed. */
export function conflictView(
  versions: ConflictVersions,
  names: SideNames,
  actions: { resolve: (resolution: Resolution) => void; openInCodeEditor: () => void },
): HTMLElement {
  const [base, ours, theirs] = [versions.base, versions.ours, versions.theirs].map((text) =>
    text === null ? null : parseSavedScene(text),
  );
  if (base && ours && theirs && mergeScenes(base, ours, theirs)) {
    return sceneConflict({ base, ours, theirs }, names, actions.resolve);
  }

  const { isText } = versions;
  const isDeleted = (side: Side): boolean => versions[side] === null && versions.isText;
  const choose = (side: Side): HTMLButtonElement => {
    const text = isDeleted(side)
      ? `Delete It, like ${names[side]}`
      : `Use the File of ${names[side]}`;
    return button(text, () => actions.resolve({ side }));
  };
  const deleted = (['ours', 'theirs'] as const).find(isDeleted);
  const other = deleted === 'ours' ? 'theirs' : 'ours';
  const what =
    deleted === undefined
      ? 'Both branches changed this file.'
      : `${names[deleted]} deleted this file, and ${names[other]} changed it.`;
  const canEdit = isText && deleted === undefined;
  const how = 'To take something of both, edit it in the code editor and mark it as resolved.';
  return h(
    'div',
    { class: 'version-conflict' },
    h('p', { text: canEdit ? `${what} ${how}` : what }),
    h('div', { class: 'version-buttons' }, choose('ours'), choose('theirs')),
    canEdit &&
      h(
        'div',
        { class: 'version-buttons' },
        button('Open in Code Editor', actions.openInCodeEditor),
        button('Mark as Resolved', () => actions.resolve(null)),
      ),
  );
}

/** A question for each thing of a scene or prefab that both branches changed in another way. */
function sceneConflict(
  { base, ours, theirs }: Record<'base' | Side, SavedScene>,
  names: SideNames,
  resolve: (resolution: Resolution) => void,
): HTMLElement {
  const choices = new Map<string, Side>();
  const { conflicts } = mergeScenes(base, ours, theirs)!;
  const nameOf = objectNames([ours, theirs, base]);
  const count = h('p', { attrs: { role: 'status' } });
  const save = button('Resolve', () => {
    const { text, warnings } = mergeScenes(base, ours, theirs, choices)!;
    resolve({ contents: text, warnings });
  });
  save.classList.add('primary');

  const update = (): void => {
    const open = conflicts.length - choices.size;
    save.disabled = open > 0;
    count.textContent =
      conflicts.length === 0
        ? 'The changes of both branches fit together.'
        : open === 0
          ? 'Everything is decided.'
          : `${open} of ${conflicts.length} left to decide.`;
  };

  const question = (conflict: MergeConflict): HTMLElement => {
    const { id, path, component, property } = conflict;
    const title = property === null ? componentName(component) : propertyName(conflict);
    const option = (side: Side): HTMLElement => {
      const input = h('input', {
        attrs: { type: 'radio', name: `conflict ${id}` },
        dataset: { side },
      });
      input.addEventListener('change', () => {
        choices.set(id, side);
        update();
      });
      const name = h('span', { class: 'dim', text: names[side] });
      return h('label', {}, input, name, sideView(conflict, side, nameOf));
    };
    return h(
      'li',
      {},
      h(
        'fieldset',
        {},
        h('legend', {}, objectPath(path), title && h('span', { text: ` › ${title}` })),
        option('ours'),
        option('theirs'),
        property !== null && h('p', { class: 'dim' }, 'Before: ', valueView(conflict.base, nameOf)),
      ),
    );
  };

  const list = h('ul', { class: 'version-objects' }, ...conflicts.map(question));

  const all = (side: Side): HTMLButtonElement =>
    button(`Choose All of ${names[side]}`, () => {
      const inputs = list.querySelectorAll<HTMLInputElement>(`[data-side="${side}"]`);
      for (const input of inputs) input.checked = true;
      for (const { id } of conflicts) choices.set(id, side);
      update();
    });
  update();
  return h(
    'div',
    { class: 'version-conflict' },
    h('p', {
      text: 'Both branches changed this file. What does not get in the way of each other is merged already. Choose for the rest:',
    }),
    conflicts.length > 0 && h('div', { class: 'version-buttons' }, all('ours'), all('theirs')),
    list,
    count,
    h('div', { class: 'version-buttons' }, save),
  );
}

/** What choosing a side means. */
function sideView(conflict: MergeConflict, side: Side, nameOf: NameOf): HTMLElement {
  const value = conflict[side];
  if (conflict.property !== null) return valueView(value, nameOf);
  return h('span', { text: value === undefined ? 'Remove it' : 'Keep it, with its changes' });
}
